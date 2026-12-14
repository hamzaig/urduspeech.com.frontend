export const AUTH_MODES = {
  "sign-in": {
    title: "Sign in to UrduSpeech",
    description: "Sign in to your creator studio.",
    button: "Sign in",
  },
  register: {
    title: "Create your account",
    description: "Start with 10 free minutes for transcripts and captions.",
    button: "Create account",
    success:
      "Account created. We sent you a verification email: open the link within one hour and select Verify email to activate your 10 free minutes.",
  },
  "forgot-password": {
    title: "Reset your password.",
    description: "We’ll email you a link to choose a new password.",
    button: "Send reset link",
    success:
      "If an account exists for that email, a reset link will arrive shortly.",
  },
  "reset-password": {
    title: "Choose a new password.",
    description: "Use at least 12 characters.",
    button: "Save new password",
    success: "Saved. You can now sign in.",
  },
  "verify-email": {
    title: "Verify your email.",
    description: "Confirm your email address to activate your account.",
    button: "Verify email",
    success: "Email verified. Sign in to open your Studio.",
  },
  "resend-verification": {
    title: "Request a new verification link",
    description: "Enter the email address you used to register.",
    button: "Send verification link",
    success:
      "If this email is awaiting verification, check your inbox and spam folder for a new link. It expires in one hour.",
  },
} as const;

export type AuthMode = keyof typeof AUTH_MODES;
