import {
  completeProfilePromptsRequestSchema,
  PROFILE_PROMPT_ANSWER_MAX_CHARACTERS,
  PROFILE_PROMPT_ANSWER_MIN_CHARACTERS,
  PROFILE_PROMPT_ANSWER_MIN_WORDS,
  PROFILE_PROMPT_CATALOGUE,
  PROFILE_PROMPT_COUNT,
  profilePromptAnswerInputSchema,
  type ProfilePromptAnswer,
  type ProfilePromptAnswerInput,
  type ProfilePromptId,
} from '@pro-date/contracts';
import ChevronRight from 'lucide-react-native/icons/chevron-right';
import X from 'lucide-react-native/icons/x';
import { useCallback, useMemo, useState } from 'react';
import { Keyboard, Modal, Pressable, ScrollView, StyleSheet, View } from 'react-native';

import { AppText } from '../../components/app-text';
import { IconButton } from '../../components/icon-button';
import { Screen } from '../../components/screen';
import { TextField } from '../../components/text-field';
import { useReducedMotionPreference } from '../../theme/motion';
import { colors, radii, spacing, typography } from '../../theme/tokens';
import { DraftStep } from './draft-step';
import { ProfileStepFooter } from './profile-step-footer';
import { useLoad } from './use-load';
import { useStepSave } from './use-step-save';

interface ProfilePromptsScreenProps {
  completePrompts: (prompts: ProfilePromptAnswerInput[]) => Promise<void>;
  loadPrompts: () => Promise<ProfilePromptAnswer[]>;
  onBack?: (() => void) | undefined;
}

interface PromptDraft {
  answer: string;
  promptId: ProfilePromptId | null;
}

function toDraft(answers: ProfilePromptAnswer[]): PromptDraft[] {
  return Array.from({ length: PROFILE_PROMPT_COUNT }, (_, position) => {
    const saved = answers.findLast((answer) => answer.position === position);

    return { answer: saved?.answer ?? '', promptId: saved?.promptId ?? null };
  });
}

function getPrompt(promptId: ProfilePromptId | null) {
  return PROFILE_PROMPT_CATALOGUE.find((prompt) => prompt.id === promptId);
}

function toInput(draft: PromptDraft[]): ProfilePromptAnswerInput[] {
  return draft.flatMap((item, position) =>
    item.promptId === null
      ? []
      : [{ answer: item.answer.trim(), position, promptId: item.promptId }],
  );
}

export function ProfilePromptsScreen({
  completePrompts,
  loadPrompts,
  onBack,
}: ProfilePromptsScreenProps) {
  const reducedMotion = useReducedMotionPreference();
  const load = useCallback(async () => toDraft(await loadPrompts()), [loadPrompts]);
  const loaded = useLoad(load, () => toDraft([]), 'Couldn’t load your prompts.');
  const { data: draft, setData: setDraft } = loaded;
  const { errorMessage, isSaving, save, setErrorMessage } = useStepSave(
    'Couldn’t save your prompts.',
  );
  const [pickerPosition, setPickerPosition] = useState<number | null>(null);

  const input = useMemo(() => toInput(draft), [draft]);
  const parsedDraft = completeProfilePromptsRequestSchema.safeParse({ prompts: input });
  const isReady = draft.map(
    (item, position) => profilePromptAnswerInputSchema.safeParse({ ...item, position }).success,
  );
  const readyCount = isReady.filter(Boolean).length;
  const selectedIds = new Set(draft.map((item) => item.promptId));

  const selectPrompt = (promptId: ProfilePromptId) => {
    if (pickerPosition === null) return;

    setDraft((current) =>
      current.map((item, index) => (index === pickerPosition ? { answer: '', promptId } : item)),
    );
    setPickerPosition(null);
    setErrorMessage(null);
  };

  return (
    <>
      <DraftStep
        count={`${readyCount} / ${PROFILE_PROMPT_COUNT} ready`}
        current={8}
        draft={loaded}
        errorTitle="Prompt lane unavailable"
        eyebrow="Conversation hooks"
        footer={
          <ProfileStepFooter
            accessibilityLabel="Commit prompts and continue"
            disabled={!parsedDraft.success}
            errorMessage={errorMessage}
            isSaving={isSaving}
            onPress={() => {
              if (parsedDraft.success) void save(() => completePrompts(parsedDraft.data.prompts));
            }}
          />
        }
        loadingText="Fetching your prompt draft…"
        onBack={isSaving ? undefined : onBack}
        retryLabel="Retry loading prompts"
        supportingText="Choose three. Each answer needs five words or 30 characters—specific beats polished."
        title="Give them something to reply to."
      >
        <View style={styles.promptList}>
          {draft.map((item, position) => {
            const prompt = getPrompt(item.promptId);
            const isAnswerValid = isReady[position] === true;

            return (
              <View key={position} style={styles.promptCard}>
                <View style={styles.promptMeta}>
                  <AppText style={styles.slotLabel} variant="eyebrow">
                    Prompt {position + 1}
                  </AppText>
                  {prompt === undefined ? null : (
                    <AppText style={styles.category} variant="caption">
                      {prompt.category}
                    </AppText>
                  )}
                </View>
                <Pressable
                  accessibilityLabel={
                    prompt === undefined
                      ? `Choose prompt ${position + 1}`
                      : `Change prompt ${position + 1}`
                  }
                  accessibilityRole="button"
                  disabled={isSaving}
                  onPress={() => setPickerPosition(position)}
                  style={({ pressed }) => [styles.selector, pressed && styles.selectorPressed]}
                >
                  <AppText style={prompt === undefined ? styles.placeholder : styles.question}>
                    {prompt?.text ?? 'Choose a conversation starter'}
                  </AppText>
                  <ChevronRight size={20} color={colors.plum} />
                </Pressable>
                {prompt === undefined ? null : (
                  <>
                    <TextField
                      accessibilityHint="Enter at least five words or 30 characters. Use Done to close the keyboard."
                      accessibilityLabel={`Answer prompt ${position + 1}`}
                      editable={!isSaving}
                      maxLength={PROFILE_PROMPT_ANSWER_MAX_CHARACTERS}
                      multiline
                      onChangeText={(answer) =>
                        setDraft((current) =>
                          current.map((currentItem, index) =>
                            index === position ? { ...currentItem, answer } : currentItem,
                          ),
                        )
                      }
                      onSubmitEditing={() => Keyboard.dismiss()}
                      placeholder="The answer only you could write"
                      placeholderTextColor={colors.muted}
                      returnKeyType="done"
                      scrollEnabled
                      selectionColor={colors.plum}
                      style={styles.answerInput}
                      submitBehavior="blurAndSubmit"
                      textAlignVertical="top"
                      value={item.answer}
                    />
                    <AppText
                      accessibilityLiveRegion="polite"
                      style={isAnswerValid ? styles.validGuidance : styles.guidance}
                      variant="caption"
                    >
                      {isAnswerValid
                        ? 'Ready'
                        : `Keep going · ${PROFILE_PROMPT_ANSWER_MIN_WORDS} words or ${PROFILE_PROMPT_ANSWER_MIN_CHARACTERS} characters`}
                    </AppText>
                    <AppText style={styles.guidance} variant="caption">
                      {item.answer.length} / {PROFILE_PROMPT_ANSWER_MAX_CHARACTERS}
                    </AppText>
                  </>
                )}
              </View>
            );
          })}
        </View>
      </DraftStep>

      <Modal
        animationType={reducedMotion ? 'none' : 'slide'}
        onRequestClose={() => setPickerPosition(null)}
        presentationStyle="pageSheet"
        visible={pickerPosition !== null}
      >
        <Screen style={styles.modalScreen}>
          <View style={styles.modalHeader}>
            <View style={styles.modalHeading}>
              <AppText variant="eyebrow">Curated, not crowded</AppText>
              <AppText variant="title">Choose prompt {(pickerPosition ?? 0) + 1}</AppText>
            </View>
            <IconButton
              label="Close prompt picker"
              icon={X}
              onPress={() => setPickerPosition(null)}
            />
          </View>
          <ScrollView
            contentContainerStyle={styles.catalogue}
            keyboardShouldPersistTaps="handled"
            showsVerticalScrollIndicator={false}
          >
            {PROFILE_PROMPT_CATALOGUE.map((prompt) => {
              const isCurrent =
                pickerPosition === null ? false : draft[pickerPosition]?.promptId === prompt.id;
              const isUsedElsewhere = selectedIds.has(prompt.id) && !isCurrent;

              return (
                <Pressable
                  accessibilityLabel={prompt.text}
                  accessibilityRole="button"
                  accessibilityState={{ disabled: isUsedElsewhere, selected: isCurrent }}
                  disabled={isUsedElsewhere}
                  key={prompt.id}
                  onPress={() => selectPrompt(prompt.id)}
                  style={({ pressed }) => [
                    styles.catalogueItem,
                    isCurrent && styles.catalogueItemSelected,
                    isUsedElsewhere && styles.catalogueItemDisabled,
                    pressed && styles.selectorPressed,
                  ]}
                >
                  <AppText style={styles.category} variant="caption">
                    {prompt.category}
                  </AppText>
                  <AppText style={styles.catalogueQuestion}>{prompt.text}</AppText>
                </Pressable>
              );
            })}
          </ScrollView>
        </Screen>
      </Modal>
    </>
  );
}

const styles = StyleSheet.create({
  answerInput: {
    backgroundColor: colors.background,
    borderRadius: radii.sm,
    fontSize: typography.size.body,
    lineHeight: 24,
    minHeight: 112,
  },
  catalogue: {
    gap: spacing.sm,
    paddingBottom: spacing.xxl,
  },
  catalogueItem: {
    backgroundColor: colors.surface,
    borderColor: colors.border,
    borderRadius: radii.md,
    borderWidth: 1,
    gap: spacing.xs,
    minHeight: 88,
    padding: spacing.md,
  },
  catalogueItemDisabled: {
    opacity: 0.4,
  },
  catalogueItemSelected: {
    backgroundColor: colors.plumSoft,
    borderColor: colors.plum,
  },
  catalogueQuestion: {
    fontFamily: typography.family.medium,
    lineHeight: 23,
  },
  category: {
    flexShrink: 1,
    color: colors.plum,
    fontFamily: typography.family.medium,
  },
  guidance: {
    color: colors.muted,
    textAlign: 'right',
  },
  modalHeader: {
    alignItems: 'center',
    flexDirection: 'row',
    gap: spacing.md,
    justifyContent: 'space-between',
    marginBottom: spacing.lg,
  },
  modalHeading: {
    flex: 1,
    gap: spacing.xs,
  },
  modalScreen: {
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.md,
  },
  placeholder: {
    color: colors.muted,
    flex: 1,
  },
  promptCard: {
    backgroundColor: colors.surface,
    borderColor: colors.border,
    borderRadius: radii.md,
    borderWidth: 1,
    gap: spacing.sm,
    padding: spacing.md,
  },
  promptList: {
    gap: spacing.md,
    marginTop: spacing.sm,
  },
  promptMeta: {
    alignItems: 'center',
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.sm,
    justifyContent: 'space-between',
  },
  question: {
    flex: 1,
    fontFamily: typography.family.medium,
    lineHeight: 23,
  },
  selector: {
    alignItems: 'center',
    borderBottomColor: colors.border,
    borderBottomWidth: 1,
    flexDirection: 'row',
    gap: spacing.sm,
    justifyContent: 'space-between',
    minHeight: 58,
    paddingVertical: spacing.sm,
  },
  selectorPressed: {
    opacity: 0.72,
  },
  slotLabel: {
    color: colors.muted,
  },
  validGuidance: {
    color: colors.plum,
    textAlign: 'right',
  },
});
