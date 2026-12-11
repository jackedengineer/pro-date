import {
  emailOtp,
  getSafeAuthErrorDiagnostic,
  getSafeAuthErrorMessage,
  isIndianE164PhoneNumber,
  phoneOtp,
} from './clerk-otp';

function clerkError(code: string): unknown {
  return { errors: [{ code }] };
}

describe('isIndianE164PhoneNumber', () => {
  it('accepts only normalized Indian mobile numbers', () => {
    expect(isIndianE164PhoneNumber('+919876543210')).toBe(true);
    expect(isIndianE164PhoneNumber('+911123456789')).toBe(false);
    expect(isIndianE164PhoneNumber('9876543210')).toBe(false);
    expect(isIndianE164PhoneNumber(undefined)).toBe(false);
  });
});

/** A pending Clerk sign-in whose operations succeed unless a test says otherwise. */
function pendingSignIn(overrides: { create?: jest.Mock; verifyCode?: jest.Mock } = {}) {
  const succeed = () => jest.fn().mockResolvedValue({ error: null });
  const code = { sendCode: succeed(), verifyCode: overrides.verifyCode ?? succeed() };

  return {
    create: overrides.create ?? succeed(),
    emailCode: code,
    finalize: succeed(),
    phoneCode: code,
    reset: jest.fn(),
    sendCode: code.sendCode,
    status: 'needs_first_factor',
  };
}

/** A sign-up that reaches `status` once the verified sign-in is transferred to it. */
function pendingSignUp(status: string) {
  const signUp = {
    create: jest.fn().mockImplementation(() => {
      signUp.status = status;
      return Promise.resolve({ error: null });
    }),
    finalize: jest.fn().mockResolvedValue({ error: null }),
    status: 'missing_requirements',
  };

  return signUp;
}

describe.each([
  { account: 'number', identifier: '+919876543210', kind: 'Phone', medium: 'SMS', otp: phoneOtp },
  {
    account: 'email',
    identifier: 'priya@example.com',
    kind: 'Email',
    medium: 'email',
    otp: emailOtp,
  },
])('$kind codes', ({ account, identifier, kind, medium, otp }) => {
  const sendArguments = kind === 'Phone' ? [{ channel: 'sms' }] : [];

  it(`requests a privacy-preserving sign-in-or-sign-up ${medium} code`, async () => {
    const signIn = pendingSignIn();

    await expect(otp.request(signIn, identifier)).resolves.toEqual({ ok: true });
    expect(signIn.create).toHaveBeenCalledWith({ identifier, signUpIfMissing: true });
    expect(signIn.sendCode).toHaveBeenCalledWith(...sendArguments);
  });

  it(`does not send an ${medium} when Clerk rejects the sign-in attempt`, async () => {
    const error = clerkError('form_identifier_invalid');
    const signIn = pendingSignIn({ create: jest.fn().mockResolvedValue({ error }) });

    await expect(otp.request(signIn, identifier)).resolves.toEqual({ error, ok: false });
    expect(signIn.sendCode).not.toHaveBeenCalled();
  });

  it('reuses the active verification attempt instead of recreating the sign-in', async () => {
    const signIn = pendingSignIn();

    await expect(otp.resend(signIn)).resolves.toEqual({ ok: true });
    expect(signIn.sendCode).toHaveBeenCalledWith(...sendArguments);
    expect(signIn.create).not.toHaveBeenCalled();
  });

  it('finalizes an existing user sign-in after successful verification', async () => {
    const signIn = pendingSignIn({
      verifyCode: jest.fn().mockImplementation(() => {
        signIn.status = 'complete';
        return Promise.resolve({ error: null });
      }),
    });
    const signUp = pendingSignUp('complete');

    await expect(otp.verify(signIn, signUp, '123456')).resolves.toEqual({ ok: true });
    expect(signIn.finalize).toHaveBeenCalledTimes(1);
    expect(signUp.create).not.toHaveBeenCalled();
  });

  it(`transfers a verified unknown ${account} to sign-up and finalizes its session`, async () => {
    const error = { code: 'sign_up_if_missing_transfer' };
    const signIn = pendingSignIn({ verifyCode: jest.fn().mockResolvedValue({ error }) });
    const signUp = pendingSignUp('complete');

    await expect(otp.verify(signIn, signUp, '123456')).resolves.toEqual({ ok: true });
    expect(signUp.create).toHaveBeenCalledWith({ transfer: true });
    expect(signUp.finalize).toHaveBeenCalledTimes(1);
  });
});

describe('verifyPhoneCode', () => {
  it('returns a recoverable state when Clerk requires account fields not owned by auth', async () => {
    const error = clerkError('sign_up_if_missing_transfer');
    const signIn = pendingSignIn({ verifyCode: jest.fn().mockResolvedValue({ error }) });
    const signUp = pendingSignUp('missing_requirements');

    await expect(phoneOtp.verify(signIn, signUp, '123456')).resolves.toEqual({
      kind: 'missing_requirements',
      ok: false,
    });
    expect(signUp.finalize).not.toHaveBeenCalled();
  });
});

describe('verifyEmailCode', () => {
  it('uses the nested Clerk API error code when the response wrapper has a generic code', async () => {
    const error = {
      code: 'api_response_error',
      errors: [{ code: 'sign_up_if_missing_transfer' }],
      status: 404,
    };
    const signIn = pendingSignIn({ verifyCode: jest.fn().mockResolvedValue({ error }) });
    const signUp = pendingSignUp('complete');

    await expect(emailOtp.verify(signIn, signUp, '123456')).resolves.toEqual({ ok: true });
    expect(signUp.create).toHaveBeenCalledWith({ transfer: true });
    expect(signUp.finalize).toHaveBeenCalledTimes(1);
  });
});

describe('getSafeAuthErrorMessage', () => {
  it('maps known provider failures without exposing raw provider content', () => {
    expect(getSafeAuthErrorMessage(clerkError('form_code_incorrect'), 'verify')).toBe(
      'That code is not correct. Try again.',
    );
    expect(getSafeAuthErrorMessage(clerkError('verification_expired'), 'verify')).toBe(
      'That code has expired. Send a new one.',
    );
    expect(getSafeAuthErrorMessage(clerkError('too_many_requests'), 'request')).toBe(
      'Too many attempts. Wait a moment and try again.',
    );
    expect(
      getSafeAuthErrorMessage(clerkError('form_email_address_invalid'), 'request', 'email'),
    ).toBe('Enter a valid email address and try again.');
    expect(
      getSafeAuthErrorMessage(clerkError('dev_monthly_email_limit_exceeded'), 'request', 'email'),
    ).toBe('The development email limit has been reached. Use a Clerk test email instead.');
    expect(getSafeAuthErrorMessage(clerkError('verification_failed'), 'verify', 'email')).toBe(
      'Too many failed attempts. Send a new code and try again.',
    );
    expect(
      getSafeAuthErrorMessage(clerkError('verification_code_too_many_attempts'), 'verify', 'email'),
    ).toBe('Too many failed attempts. Wait a moment, then send a new code.');
    expect(
      getSafeAuthErrorMessage(clerkError('verification_code_not_sent'), 'verify', 'email'),
    ).toBe('That code was not issued. Send a new code and try again.');
    expect(
      getSafeAuthErrorMessage(
        clerkError('verification_code_too_many_requests'),
        'request',
        'email',
      ),
    ).toBe('Too many code requests. Wait a moment and try again.');
  });

  it('uses action-specific fallback copy for unknown errors', () => {
    expect(getSafeAuthErrorMessage(new Error('private provider detail'), 'request')).toBe(
      'Couldn’t send a code right now. Check your connection and try again.',
    );
    expect(getSafeAuthErrorMessage(new Error('private provider detail'), 'verify')).toBe(
      'Couldn’t verify that code. Try again.',
    );
  });
});

describe('getSafeAuthErrorDiagnostic', () => {
  it('returns only non-sensitive provider metadata for development diagnostics', () => {
    expect(
      getSafeAuthErrorDiagnostic({
        code: 'api_response_error',
        errors: [
          {
            code: 'verification_failed',
            longMessage: 'private provider detail',
            message: 'private provider detail',
          },
        ],
        message: 'private response detail',
        name: 'ClerkAPIResponseError',
        status: 400,
      }),
    ).toEqual({
      code: 'verification_failed',
      name: 'ClerkAPIResponseError',
      status: 400,
    });
  });

  it('uses neutral placeholders when an error has no safe provider metadata', () => {
    expect(getSafeAuthErrorDiagnostic(new Error('private provider detail'))).toEqual({
      code: 'unclassified',
      name: 'Error',
      status: null,
    });
  });
});
