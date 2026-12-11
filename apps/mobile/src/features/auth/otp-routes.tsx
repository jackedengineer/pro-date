import { useAuth, useSignIn, useSignUp } from '@clerk/expo';
import { Redirect, router } from 'expo-router';
import { useState } from 'react';

import { isClerkConfigured } from '../../config/public-env';
import { isValidEmailAddress, maskEmailAddress, maskIndianPhoneNumber } from './auth-identifiers';
import {
  emailOtp,
  getSafeAuthErrorDiagnostic,
  getSafeAuthErrorMessage,
  isIndianE164PhoneNumber,
  phoneOtp,
} from './clerk-otp';
import { EmailEntryScreen } from './email-entry-screen';
import { OtpVerificationScreen } from './otp-verification-screen';
import { PhoneEntryScreen } from './phone-entry-screen';
import { useResendCountdown } from './use-resend-countdown';

const RESEND_COOLDOWN_SECONDS = 30;

const methods = {
  email: {
    EntryScreen: EmailEntryScreen,
    changeLabel: 'Change email address',
    entryPath: '/auth/email',
    isIdentifier: isValidEmailAddress,
    mask: maskEmailAddress,
    missingRequirements:
      'Account setup needs another Clerk field. Check the dashboard sign-up requirements.',
    name: 'Email',
    otp: emailOtp,
    resendFailed: 'Couldn’t send another code. Change your email and try again.',
    switchPath: '/auth/phone',
    verifyPath: '/auth/verify-email',
  },
  phone: {
    EntryScreen: PhoneEntryScreen,
    changeLabel: 'Change phone number',
    entryPath: '/auth/phone',
    isIdentifier: isIndianE164PhoneNumber,
    mask: maskIndianPhoneNumber,
    missingRequirements:
      'Account setup needs an unsupported Clerk field. Check the dashboard phone-only settings.',
    name: 'Phone',
    otp: phoneOtp,
    resendFailed: 'Couldn’t send another code. Change your number and try again.',
    switchPath: '/auth/email',
    verifyPath: '/auth/verify',
  },
} as const;

interface OtpRouteProps {
  method: keyof typeof methods;
}

export function RequestCodeRoute({ method }: OtpRouteProps) {
  return isClerkConfigured ? (
    <ConfiguredRequestCode method={method} />
  ) : (
    <UnconfiguredRequestCode method={method} />
  );
}

function UnconfiguredRequestCode({ method }: OtpRouteProps) {
  const { EntryScreen, name, switchPath } = methods[method];
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  return (
    <EntryScreen
      errorMessage={errorMessage}
      onBack={() => router.back()}
      onContinue={() => {
        setErrorMessage(
          `${name} verification is not configured on this build. Add the Clerk publishable key and restart Expo.`,
        );
      }}
      onSwitchMethod={() => router.replace(switchPath)}
    />
  );
}

function ConfiguredRequestCode({ method }: OtpRouteProps) {
  const { EntryScreen, name, otp, switchPath, verifyPath } = methods[method];
  const { isLoaded, isSignedIn } = useAuth();
  const { signIn } = useSignIn();
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  if (!isLoaded) {
    return null;
  }

  if (isSignedIn) {
    return <Redirect href="/onboarding" />;
  }

  const sendCode = async (identifier: string) => {
    if (signIn === null || isSubmitting) {
      return;
    }

    setIsSubmitting(true);
    setErrorMessage(null);
    const result = await otp.request(signIn, identifier);

    if (result.ok) {
      router.push(verifyPath);
    } else if ('error' in result) {
      setErrorMessage(getSafeAuthErrorMessage(result.error, 'request', method));
    } else {
      setErrorMessage(`${name} verification could not start. Try again.`);
    }

    setIsSubmitting(false);
  };

  return (
    <EntryScreen
      errorMessage={errorMessage}
      isSubmitting={isSubmitting}
      onBack={() => router.back()}
      onContinue={(identifier) => void sendCode(identifier)}
      onSwitchMethod={() => {
        void signIn?.reset();
        router.replace(switchPath);
      }}
    />
  );
}

export function VerifyCodeRoute({ method }: OtpRouteProps) {
  return isClerkConfigured ? (
    <ConfiguredVerifyCode method={method} />
  ) : (
    <Redirect href={methods[method].entryPath} />
  );
}

function ConfiguredVerifyCode({ method }: OtpRouteProps) {
  const { changeLabel, entryPath, isIdentifier, mask, missingRequirements, otp, resendFailed } =
    methods[method];
  const { signIn } = useSignIn();
  const { signUp } = useSignUp();
  const { restart, secondsRemaining } = useResendCountdown(RESEND_COOLDOWN_SECONDS);
  const [activity, setActivity] = useState<'idle' | 'resending' | 'verifying'>('idle');
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const identifier = signIn?.identifier;

  if (!isIdentifier(identifier)) {
    return <Redirect href={entryPath} />;
  }

  const submitCode = async (code: string) => {
    if (signIn === null || signUp === null || activity !== 'idle') {
      return;
    }

    setActivity('verifying');
    setErrorMessage(null);
    const result = await otp.verify(signIn, signUp, code);

    if (result.ok) {
      router.replace('/onboarding');
      return;
    }

    if ('error' in result) {
      if (__DEV__ && method === 'email') {
        console.info('[auth] Clerk email OTP verification failed', {
          ...getSafeAuthErrorDiagnostic(result.error),
          signInStatus: signIn.status,
          signUpStatus: signUp.status,
        });
      }

      setErrorMessage(getSafeAuthErrorMessage(result.error, 'verify', method));
    } else if (result.kind === 'missing_requirements') {
      setErrorMessage(missingRequirements);
    } else {
      setErrorMessage('This account needs an authentication step Merge does not support yet.');
    }

    setActivity('idle');
  };

  const resendCode = async () => {
    if (signIn === null || secondsRemaining !== 0 || activity !== 'idle') {
      return;
    }

    setActivity('resending');
    setErrorMessage(null);
    const result = await otp.resend(signIn);

    if (result.ok) {
      restart();
    } else if ('error' in result) {
      setErrorMessage(getSafeAuthErrorMessage(result.error, 'request', method));
    } else {
      setErrorMessage(resendFailed);
    }

    setActivity('idle');
  };

  return (
    <OtpVerificationScreen
      changeDestinationAccessibilityLabel={changeLabel}
      destination={mask(identifier)}
      errorMessage={errorMessage}
      isResending={activity === 'resending'}
      isSubmitting={activity === 'verifying'}
      onBack={() => {
        void signIn?.reset();
        router.replace(entryPath);
      }}
      onResend={() => void resendCode()}
      onSubmit={(code) => void submitCode(code)}
      resendSecondsRemaining={secondsRemaining}
    />
  );
}
