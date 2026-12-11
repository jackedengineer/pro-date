type ClerkOperationResult = Promise<{ error: unknown }>;

interface ClerkSignInOtpBase {
  create: (params: { identifier: string; signUpIfMissing: true }) => ClerkOperationResult;
  finalize: () => ClerkOperationResult;
  reset: () => ClerkOperationResult;
  readonly status: string | null;
}

interface ClerkPhoneSignInOtp extends ClerkSignInOtpBase {
  phoneCode: {
    sendCode: (params?: { channel: 'sms' }) => ClerkOperationResult;
    verifyCode: (params: { code: string }) => ClerkOperationResult;
  };
}

interface ClerkEmailSignInOtp extends ClerkSignInOtpBase {
  emailCode: {
    sendCode: () => ClerkOperationResult;
    verifyCode: (params: { code: string }) => ClerkOperationResult;
  };
}

interface ClerkSignUpTransfer {
  create: (params: { transfer: true }) => ClerkOperationResult;
  finalize: () => ClerkOperationResult;
  readonly status: string | null;
}

type AuthAction = 'request' | 'verify';
type AuthIdentifier = 'email' | 'phone';

const INDIAN_E164_PATTERN = /^\+91[6-9]\d{9}$/;

type AuthResult =
  | { ok: true }
  | { error: unknown; ok: false }
  | { kind: 'missing_requirements' | 'unsupported_state'; ok: false };

function isUnknownRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

export function isIndianE164PhoneNumber(value: unknown): value is string {
  return typeof value === 'string' && INDIAN_E164_PATTERN.test(value);
}

function getClerkErrorCode(error: unknown): string | null {
  if (!isUnknownRecord(error)) {
    return null;
  }

  const nested: unknown = Array.isArray(error['errors']) ? error['errors'][0] : undefined;
  const codes = [isUnknownRecord(nested) ? nested['code'] : undefined, error['code']];

  return codes.find((code) => typeof code === 'string') ?? null;
}

export function getSafeAuthErrorDiagnostic(error: unknown): {
  code: string;
  name: string;
  status: number | null;
} {
  const code = getClerkErrorCode(error) ?? 'unclassified';

  if (!isUnknownRecord(error)) {
    return { code, name: 'UnknownError', status: null };
  }

  const name = typeof error['name'] === 'string' ? error['name'] : 'UnknownError';
  const status = typeof error['status'] === 'number' ? error['status'] : null;

  return { code, name, status };
}

export function getSafeAuthErrorMessage(
  error: unknown,
  action: AuthAction,
  identifier: AuthIdentifier = 'phone',
): string {
  switch (getClerkErrorCode(error)) {
    case 'form_code_incorrect':
    case 'form_code_pwned':
      return 'That code is not correct. Try again.';
    case 'verification_expired':
      return 'That code has expired. Send a new one.';
    case 'verification_failed':
      return 'Too many failed attempts. Send a new code and try again.';
    case 'verification_code_too_many_attempts':
      return 'Too many failed attempts. Wait a moment, then send a new code.';
    case 'verification_code_not_sent':
    case 'verification_not_sent':
      return 'That code was not issued. Send a new code and try again.';
    case 'verification_code_too_many_requests':
      return 'Too many code requests. Wait a moment and try again.';
    case 'form_phone_number_invalid':
      return 'Enter a valid mobile number and try again.';
    case 'form_email_address_invalid':
    case 'form_identifier_invalid':
      return identifier === 'email'
        ? 'Enter a valid email address and try again.'
        : 'Enter a valid mobile number and try again.';
    case 'dev_monthly_email_limit_exceeded':
      return 'The development email limit has been reached. Use a Clerk test email instead.';
    case 'too_many_requests':
      return 'Too many attempts. Wait a moment and try again.';
    default:
      return action === 'request'
        ? 'Couldn’t send a code right now. Check your connection and try again.'
        : 'Couldn’t verify that code. Try again.';
  }
}

interface CodeChannel {
  send: () => ClerkOperationResult;
  verify: (code: string) => ClerkOperationResult;
}

function toAuthResult({ error }: { error: unknown }): AuthResult {
  return error === null ? { ok: true } : { error, ok: false };
}

async function attempt(run: () => Promise<AuthResult>): Promise<AuthResult> {
  try {
    return await run();
  } catch (error) {
    return { error, ok: false };
  }
}

/** Finalizes the sign-in, or the sign-up that Clerk asks for when the account is new. */
async function completeVerification(
  signIn: ClerkSignInOtpBase,
  signUp: ClerkSignUpTransfer,
  verified: { error: unknown },
): Promise<AuthResult> {
  const isNewAccount = getClerkErrorCode(verified.error) === 'sign_up_if_missing_transfer';
  const { error } = isNewAccount ? await signUp.create({ transfer: true }) : verified;

  if (error !== null) {
    return { error, ok: false };
  }

  const session = isNewAccount ? signUp : signIn;

  if (isNewAccount && signUp.status === 'missing_requirements') {
    return { kind: 'missing_requirements', ok: false };
  }

  return session.status === 'complete'
    ? toAuthResult(await session.finalize())
    : { kind: 'unsupported_state', ok: false };
}

function createOtp<SignIn extends ClerkSignInOtpBase>(channel: (signIn: SignIn) => CodeChannel) {
  return {
    request: (signIn: SignIn, identifier: string) =>
      attempt(async () => {
        const created = await signIn.create({ identifier, signUpIfMissing: true });

        return toAuthResult(created.error === null ? await channel(signIn).send() : created);
      }),
    resend: (signIn: SignIn) => attempt(async () => toAuthResult(await channel(signIn).send())),
    verify: (signIn: SignIn, signUp: ClerkSignUpTransfer, code: string) =>
      attempt(async () => completeVerification(signIn, signUp, await channel(signIn).verify(code))),
  };
}

export const phoneOtp = createOtp(({ phoneCode }: ClerkPhoneSignInOtp) => ({
  send: () => phoneCode.sendCode({ channel: 'sms' }),
  verify: (code) => phoneCode.verifyCode({ code }),
}));

export const emailOtp = createOtp(({ emailCode }: ClerkEmailSignInOtp) => ({
  send: () => emailCode.sendCode(),
  verify: (code) => emailCode.verifyCode({ code }),
}));
