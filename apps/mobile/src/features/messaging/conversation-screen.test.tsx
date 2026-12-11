import { act, fireEvent, render, waitFor } from '@testing-library/react-native';
import {
  CONVERSATION_UNAVAILABLE,
  type Conversation,
  type MessageContext,
} from '@pro-date/contracts';
import { ApiRequestError } from '../../api/http-client';
import { ChatThread, type ChatRow } from './chat-thread';
import { ConversationScreen } from './conversation-screen';
import { router } from 'expo-router';
import { useMessaging, type MessagingRuntime } from './messaging-provider';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import type { FlashListProps } from '@shopify/flash-list';
import { Alert, type FlatList } from 'react-native';
import {
  conversation,
  historyPage,
  message,
  owner,
  quietServer,
  quietStorage,
} from './messaging-test-support';

jest.mock('expo-router', () => ({ router: { replace: jest.fn() } }));
jest.mock('./messaging-provider', () => ({ useMessaging: jest.fn() }));
// The gesture's native boundary is covered in swipe-to-reply.test.tsx.
jest.mock('react-native-gesture-handler/ReanimatedSwipeable', () => {
  const React = jest.requireActual<typeof import('react')>('react');
  const { View } = jest.requireActual<typeof import('react-native')>('react-native');
  return React.forwardRef(function Swipe(props: { children: React.ReactNode }, ref) {
    React.useImperativeHandle(ref, () => ({ reset: jest.fn(), close: jest.fn() }));
    return <View>{props.children}</View>;
  });
});
jest.mock('react-native-keyboard-controller', () =>
  jest.requireActual<typeof import('react-native-keyboard-controller')>(
    'react-native-keyboard-controller/jest',
  ),
);
jest.mock('react-native-reanimated', () => {
  const React = jest.requireActual<typeof import('react')>('react');
  const shared = jest.requireActual<typeof import('../../../__mocks__/react-native-reanimated')>(
    '../../../__mocks__/react-native-reanimated',
  );
  return {
    ...shared,
    __esModule: true,
    useSharedValue: (initial: number) => React.useRef({ value: initial, set: jest.fn() }).current,
  };
});
jest.mock('@shopify/flash-list', () => {
  const React = jest.requireActual<typeof import('react')>('react');
  const Native = jest.requireActual<typeof import('react-native')>('react-native');
  return {
    FlashList: React.forwardRef<FlatList<ChatRow>, FlashListProps<ChatRow>>(
      function TestList(props, ref) {
        const Scroll = props.renderScrollComponent;
        return (
          <Native.FlatList
            data={props.data ?? undefined}
            keyExtractor={props.keyExtractor ?? ((_row, index) => String(index))}
            renderItem={({ item, index }) =>
              props.renderItem?.({ item, index, target: 'Cell' }) ?? null
            }
            ListHeaderComponent={props.ListHeaderComponent ?? undefined}
            ListEmptyComponent={props.ListEmptyComponent ?? undefined}
            ref={ref}
            renderScrollComponent={(scrollProps) =>
              Scroll === undefined ? (
                <Native.ScrollView {...scrollProps} />
              ) : (
                React.createElement(Scroll, scrollProps)
              )
            }
          />
        );
      },
    ),
  };
});
const { id } = conversation;
const threads: ChatThread[] = [];
function Subject() {
  return (
    <SafeAreaProvider
      initialMetrics={{
        frame: { x: 0, y: 0, width: 390, height: 844 },
        insets: { top: 47, right: 0, bottom: 34, left: 0 },
      }}
    >
      <ConversationScreen id={id} />
    </SafeAreaProvider>
  );
}
function setup(cached: Conversation | null = conversation) {
  const storage = quietStorage(cached);
  const api = quietServer();
  api.capabilities.mockResolvedValue({ replies: false, reactions: false });
  const thread = new ChatThread(id, owner, storage, api, () => owner, jest.fn());
  threads.push(thread);
  const block = jest.fn();
  const runtime = {
    ownerId: owner,
    thread: () => thread,
    watch: () => () => {},
    api,
    safety: { block, report: jest.fn() },
  } as unknown as MessagingRuntime;
  jest.mocked(useMessaging).mockReturnValue({ runtime, error: null, retry: jest.fn() });
  return { thread, api, storage, block };
}
async function open(cached?: Conversation | null) {
  const test = setup(cached);
  await test.thread.ready;
  return { ...test, view: await render(<Subject />) };
}
const merged = { pathname: '/discover', params: { tab: 'merged' } };
beforeEach(() => jest.clearAllMocks());
afterEach(() => {
  for (const thread of threads.splice(0)) thread.dispose();
});
describe('conversation UI', () => {
  it('opens accessible message actions and shows a chosen reaction before the save completes', async () => {
    const { thread, api } = setup();
    const context = { messageId: owner, revision: 1, replyTo: null, reactions: [] };
    api.capabilities.mockResolvedValue({ replies: true, reactions: true });
    api.history.mockResolvedValue(historyPage([message()], 1));
    api.contexts.mockResolvedValue({ data: [context], revision: 1 });
    api.interactionChanges.mockResolvedValue({ data: [], nextRevision: 1, latestRevision: 1 });
    const saved = Promise.withResolvers<MessageContext>();
    api.setReaction.mockReturnValue(saved.promise);
    await thread.ready;
    thread.setEnabled(true);
    await thread.sync();
    const view = await render(<Subject />);
    await fireEvent(
      view.getByHintText('Long press for reactions and message actions'),
      'accessibilityAction',
      { nativeEvent: { actionName: 'react' } },
    );
    await fireEvent.press(view.getByRole('button', { name: 'Add Fire reaction' }));
    expect(view.queryByTestId('reaction-picker-pill')).toBeNull();
    expect(view.queryByText('Saving reaction…')).toBeNull();
    expect(view.getByRole('button', { name: 'Remove Fire reaction, 1 person' })).toBeDisabled();
    await act(() => {
      saved.resolve({
        ...context,
        revision: 2,
        reactions: [{ userId: owner, reaction: 'FIRE', revision: 1 }],
      });
    });
    expect(view.getByRole('button', { name: 'Remove Fire reaction, 1 person' })).not.toBeDisabled();
  });
  it('does not call an uncached existing history a brand-new conversation', async () => {
    const { view } = await open({ ...conversation, lastMessage: message() });
    expect(view.queryByText('You both approved the merge.')).toBeNull();
    expect(view.getByText('Your conversation is not loaded yet.')).toBeTruthy();
  });
  it('does not invite a first message when a conversation has not loaded', async () => {
    const { view } = await open(null);
    expect(view.queryByText('You both approved the merge.')).toBeNull();
    expect(view.getByText('Your conversation is not loaded yet.')).toBeTruthy();
    expect(view.getByRole('button', { name: 'Send message' })).toBeDisabled();
  });
  it('returns to Merged after confirmed unmatch and clears the device conversation', async () => {
    const { api, storage, view } = await open();
    const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
    try {
      await fireEvent.press(view.getByRole('button', { name: 'More chat options' }));
      await fireEvent.press(view.getByRole('button', { name: 'Unmatch' }));
      await act(() => {
        alert.mock.calls[0]?.[2]?.find((button) => button.text === 'Unmatch')?.onPress?.();
      });
      await waitFor(() => expect(api.unmatch).toHaveBeenCalledWith(id));
      expect(storage.clear).toHaveBeenCalledWith(id);
      expect(router.replace).toHaveBeenCalledWith(merged);
    } finally {
      alert.mockRestore();
    }
  });
  it('returns to Merged after blocking rather than leaving a cached chat open', async () => {
    const { block, storage, view } = await open();
    await fireEvent.press(view.getByRole('button', { name: 'More chat options' }));
    await fireEvent.press(view.getByRole('button', { name: 'Report or block' }));
    await fireEvent.press(view.getByRole('button', { name: 'Block this member' }));
    await waitFor(() => expect(block).toHaveBeenCalledWith(conversation.member.userId));
    expect(storage.clear).toHaveBeenCalledWith(id);
    expect(router.replace).toHaveBeenCalledWith(merged);
  });
  it('shows the real match, multiline composer, safe message states and accessible safety controls', async () => {
    const { view } = await open();
    expect(view.getByText('Avery')).toBeTruthy();
    expect(view.getByText('You both approved the merge.')).toBeTruthy();
    expect(
      view.getByText(
        'Ship the first hello. A question about their profile is a good place to start.',
      ),
    ).toBeTruthy();
    expect(view.getByRole('button', { name: 'Chat notifications' })).toBeTruthy();
    expect(view.queryByRole('button', { name: 'Report or block' })).toBeNull();
    await fireEvent.press(view.getByRole('button', { name: 'More chat options' }));
    expect(view.getByRole('button', { name: 'Report or block' })).toBeTruthy();
    expect(view.getByRole('button', { name: 'Unmatch' })).toBeTruthy();
    await fireEvent.press(view.getByRole('button', { name: 'More chat options' }));
    expect(view.queryByRole('button', { name: 'Unmatch' })).toBeNull();
    await fireEvent.changeText(view.getByLabelText('Message'), 'A thoughtful hello.');
    await fireEvent.press(view.getByRole('button', { name: 'Send message' }));
    expect(await view.findByText('A thoughtful hello.')).toBeTruthy();
    expect(await view.findByText(/· Queued$/)).toBeTruthy();
    expect(view.getByLabelText('Message').props.value).toBe('');
  });
  it('removes private cached content and disables the composer after access is revoked', async () => {
    const { thread, api, storage, view } = await open();
    api.conversation.mockRejectedValue(
      new ApiRequestError('Unavailable', 404, CONVERSATION_UNAVAILABLE, false),
    );
    await act(async () => {
      thread.setEnabled(true);
      await thread.sync();
    });
    await waitFor(() => expect(view.getByText('This connection has ended.')).toBeTruthy());
    expect(view.getByRole('button', { name: 'Send message' })).toBeDisabled();
    expect(storage.clear).toHaveBeenCalledWith(id);
  });
  it('returns directly to the Merged inbox, not a separate Messages screen', async () => {
    const { view } = await open();
    await fireEvent.press(view.getByRole('button', { name: 'Back to Merged' }));
    expect(router.replace).toHaveBeenCalledWith(merged);
  });
});
