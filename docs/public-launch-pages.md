# Public launch pages

This file records the launch design. See [DESIGN.md](../DESIGN.md) for the current interface.

The AI app now owns the public homepage, PKR plan comparison, privacy, terms,
payment/refund support and supported-format pages. Public Sans and the existing
ocean/amber palette remain the design authority. The hero reuses the explicitly
labelled caption example; there are no invented customers, accuracy claims or
account balances. Narrow layouts stack the workflow, wrap navigation and expose
wide plan tables as keyboard-focusable scrolling regions.

The one-time 10-minute trial and PKR 999/2499/5999 monthly prices follow launch-v1.
Source/render retention is 3/15/30/90 days; text survives media expiry until explicit
deletion. Upload copy discloses the scanner cap below 2 GiB, and export copy discloses
the 100 MiB Free and 256 MiB paid MP4 output limits. Media admission/render changes must pass
native CI before the advertised HEVC/HLG/PQ support reaches production.

On18November2026 the owner approved payment-issue review and correction/refunds
for confirmed duplicate/incorrect charges, missing paid-plan activation or paid
service not delivered. No automatic unused-plan refund window was requested.
The public launch copy now records that rule and its update date, preserving
applicable legal rights. No final legal jurisdiction or unverified
zero-retention/provider-erasure promise is invented. Card checkout availability
comes from the workspace API, not the static marketing page. Production promotion
still waits for healthy backend integration and release acceptance.

Validation: 18 existing boundary/upload/download tests, TypeScript, formatting and
production build pass. Local HTTP checks returned 200 for the homepage, four policy
pages, registration and studio; unknown document returned 404. Metadata, viewport,
main landmarks and policy navigation were checked. These are code/HTTP checks;
manual desktop/mobile visual and authenticated production E2E remain outstanding.
No browser automation was used. Production aliases remain unchanged.
