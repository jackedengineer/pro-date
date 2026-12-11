import { AppButton } from '../../components/app-button';
import { ErrorNote } from '../../components/error-note';
import { useStepAction } from './onboarding-mode';

interface ProfileStepFooterProps {
  accessibilityLabel: string;
  disabled?: boolean;
  errorMessage?: string | null;
  isSaving: boolean;
  onPress: () => void;
  savingLabel?: string;
}

export function ProfileStepFooter({
  accessibilityLabel,
  disabled = false,
  errorMessage = null,
  isSaving,
  onPress,
  savingLabel = 'Saving profile details',
}: ProfileStepFooterProps) {
  const action = useStepAction(accessibilityLabel);
  return (
    <>
      <ErrorNote message={errorMessage} />
      <AppButton
        accessibilityLabel={isSaving ? savingLabel : action.accessibilityLabel}
        disabled={disabled || isSaving}
        label={isSaving ? 'Saving…' : action.label}
        loading={isSaving}
        onPress={onPress}
      />
    </>
  );
}
