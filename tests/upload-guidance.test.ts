import assert from "node:assert/strict";
import test from "node:test";
import { ApiError } from "../lib/api";
import {
  finishUpload,
  uploadGuidance,
  uploadParts,
  uploadReceiptSummary,
} from "../lib/upload";

const session = {
  id: "test-upload",
  projectId: "test-project",
  mediaId: "test-media",
  byteSize: 5,
  partSize: 3,
  partCount: 2,
  state: "uploading",
  parts: [],
  finalization: null,
};
const file = new Blob(["audio"]);
const signed = "https://fixture.s3.us-east-2.amazonaws.com/file?test=private";

test("only an observed storage HTTP response can identify a refused or unavailable transfer", async (t) => {
  t.mock.method(globalThis, "fetch", async () =>
    Response.json({ url: signed }),
  );
  for (const [send, expected] of [
    [
      async () => new Response(null, { status: 403 }),
      /storage did not accept/i,
    ],
    [
      async () => new Response(null, { status: 415 }),
      /storage did not accept/i,
    ],
    [
      async () => new Response(null, { status: 503 }),
      /storage.*temporarily unavailable/i,
    ],
    [
      async () => {
        throw new TypeError("Failed to fetch " + signed);
      },
      /no response from file storage/i,
    ],
    [async () => new Response(null), /could not confirm.*part/i],
  ] as const) {
    await assert.rejects(
      uploadParts(
        file,
        session,
        () => assert.fail("unconfirmed bytes"),
        undefined,
        send,
      ),
      (error) => {
        const message = uploadGuidance(error);
        assert.match(message, expected);
        assert.doesNotMatch(
          message,
          /unsupported|your (network|connection)|amazonaws|private|UPLOAD_/i,
        );
        return true;
      },
    );
  }
});

test("only a proven local size mismatch asks for the original file as a mismatch", async (t) => {
  t.mock.method(globalThis, "fetch", async () => Response.json(session));
  await assert.rejects(
    finishUpload(new Blob(["shorter"]), session, () => {}),
    (error) => {
      assert.match(uploadGuidance(error), /different size.*original file/i);
      return true;
    },
  );
  await assert.rejects(
    uploadParts(file, { ...session, partSize: 0 }, () => {}),
    (error) => {
      assert.doesNotMatch(
        uploadGuidance(error),
        /different size|unsupported|connection/i,
      );
      return true;
    },
  );
  assert.doesNotMatch(
    uploadGuidance(new ApiError(409, "UPLOAD_SIZE_MISMATCH")),
    /selected file|different size|unsupported/i,
  );
});

test("unknown failures and unconfirmed creation or completion do not invent a cause or a new project", () => {
  for (const error of [new TypeError("fetch failure"), new Error(signed)]) {
    assert.match(
      uploadGuidance(error, "create"),
      /confirm.*project.*My projects/i,
    );
    assert.match(uploadGuidance(error), /could not confirm/i);
    assert.doesNotMatch(
      uploadGuidance(error),
      /unsupported|your (connection|network)|amazonaws|private/i,
    );
  }
  assert.match(
    uploadGuidance(new Error(), "create", true),
    /confirm.*project.*My projects/i,
  );
  assert.match(uploadGuidance(new Error(), "transfer", true), /paused/i);
  assert.match(
    uploadGuidance(new ApiError(503, "UPLOAD_COMPLETION_UNKNOWN")),
    /confirm.*finished/i,
  );
  assert.match(
    uploadGuidance(new ApiError(422, "UNSUPPORTED_MEDIA")),
    /format.*supported|support this.*format/i,
  );
  assert.doesNotMatch(
    uploadGuidance(new ApiError(415, "REQUEST_FAILED")),
    /unsupported|format/i,
  );
  assert.match(uploadGuidance(new Error(), "status"), /check.*upload status/i);
});

test("resume describes only the server's last reported parts and distinguishes pending completion", () => {
  const part = { partNumber: 1, size: 3, etag: "example" };
  assert.match(uploadReceiptSummary(session), /0 of 2 parts/i);
  assert.match(
    uploadReceiptSummary({ ...session, parts: [part] }),
    /1 of 2 parts/i,
  );
  assert.match(
    uploadReceiptSummary({
      ...session,
      parts: [part, { ...part, partNumber: 2, size: 2 }],
    }),
    /2 of 2 parts/i,
  );
  assert.match(
    uploadReceiptSummary({ ...session, state: "completing" }),
    /completion|being finished|final step/i,
  );
});

test("finishUpload retries the saved session after a refused part and finalizes only verified parts", async (t) => {
  const local = new Map<number, import("../lib/upload").PartReceipt>();
  const receipts = {
    read: (_id: string, part: number) => local.get(part) ?? null,
    save: (_id: string, part: import("../lib/upload").PartReceipt) => {
      local.set(part.partNumber, part);
    },
  };
  const remote: { partNumber: number; size: number; etag: string }[] = [];
  const signedParts: number[] = [];
  let allowLast = false,
    finalizes = 0;
  t.mock.method(
    globalThis,
    "fetch",
    async (path: string | URL, init: RequestInit) => {
      const url = new URL(path, "http://localhost");
      if (
        url.pathname === "/api/backend/v1/uploads/test-upload" &&
        !init.method
      )
        return Response.json({ ...session, parts: remote });
      if (url.pathname.endsWith("/sign")) {
        const number = Number(url.pathname.split("/").at(-2));
        signedParts.push(number);
        return Response.json({ url: signed + "&part=" + number });
      }
      if (init.method === "PUT") {
        const number = Number(url.searchParams.get("part"));
        if (number === 2 && !allowLast)
          return new Response(null, { status: 403 });
        const body = init.body as Blob;
        const etag = '"receipt-' + number + '"';
        remote.push({ partNumber: number, size: body.size, etag });
        return new Response(null, { headers: { etag } });
      }
      assert.equal(
        url.pathname,
        "/api/backend/v1/uploads/test-upload/finalize",
      );
      assert.equal(
        new Headers(init.headers).get("Idempotency-Key"),
        "finalize-test-upload",
      );
      assert.deepEqual(JSON.parse(String(init.body)), {
        parts: remote.map(({ partNumber, etag }) => ({ partNumber, etag })),
      });
      finalizes++;
      return Response.json({ ...session, state: "checksum_pending" });
    },
  );
  const progress: number[] = [];
  await assert.rejects(
    finishUpload(
      file,
      session,
      (p) => progress.push(p.completed),
      undefined,
      receipts,
    ),
    (error) => {
      assert.match(uploadGuidance(error), /storage did not accept/i);
      return true;
    },
  );
  assert.equal(finalizes, 0);
  assert.deepEqual(progress, [3]);
  allowLast = true;
  await finishUpload(
    file,
    session,
    (p) => progress.push(p.completed),
    undefined,
    receipts,
  );
  assert.deepEqual(signedParts, [1, 2, 2]);
  assert.deepEqual(progress, [3, 3, 5]);
  assert.equal(finalizes, 1);
});
