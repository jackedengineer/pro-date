import { fireEvent, render } from '@testing-library/react-native';
import { ReactionPicker } from './reaction-picker';
import type { ComponentProps } from 'react';
import { heartedRow as row } from './messaging-test-support';
import { Animated } from 'react-native';
import { MotionProvider } from '../../theme/motion';
const picker = (props: Partial<ComponentProps<typeof ReactionPicker>> = {}) => (
  <ReactionPicker
    row={row}
    ownerId="owner"
    online
    onClose={jest.fn()}
    onReply={jest.fn()}
    onReact={jest.fn()}
    onRefresh={jest.fn()}
    {...props}
  />
);
describe('curated message actions', () => {
  afterEach(() => jest.restoreAllMocks());
  it('offers exactly six accessible reactions and identifies tap-to-remove', async () => {
    const react = jest.fn();
    const view = await render(picker({ onReact: react }));
    expect(view.getAllByRole('button', { name: /reaction$/ })).toHaveLength(6);
    const heart = view.getByRole('button', { name: 'Remove Heart reaction' });
    expect(heart.props.accessibilityState).toMatchObject({ selected: true });
    await fireEvent.press(heart);
    expect(react).toHaveBeenCalledWith(row.messageId, 'HEART');
  });
  it('explains offline availability without disabling Reply', async () => {
    const reply = jest.fn();
    const view = await render(picker({ online: false, onReply: reply }));
    expect(view.getByText('Connect to change reactions. Replies can stay queued.')).toBeTruthy();
    expect(view.getByRole('button', { name: 'Remove Heart reaction' })).toBeDisabled();
    await fireEvent.press(view.getByRole('button', { name: 'Reply' }));
    expect(reply).toHaveBeenCalledWith(row.messageId);
  });
  it('uses one compact emoji row with no visible labels or progress copy', async () => {
    const view = await render(picker({ row: { ...row, reactionPending: true } }));
    expect(view.queryByText('Saving reaction…')).toBeNull();
    expect(view.queryByText('Message actions')).toBeNull();
    expect(view.queryByText('Heart ✓')).toBeNull();
    expect(view.getByTestId('reaction-picker-pill')).toHaveProp('horizontal', true);
    expect(view.getByRole('button', { name: 'Remove Heart reaction' })).toHaveStyle({
      width: 44,
      height: 44,
    });
    expect(view.getByText('❤️')).toHaveStyle({ fontSize: 24 });
  });
  it('uses a short native-driven entrance, not a new animation for every context update', async () => {
    const timing = jest.spyOn(Animated, 'timing');
    const source = {
      isReduceMotionEnabled: () => Promise.resolve(false),
      addEventListener: () => ({ remove: jest.fn() }),
    };
    const subject = (reactionPending: boolean) => (
      <MotionProvider source={source}>
        {picker({ row: { ...row, reactionPending } })}
      </MotionProvider>
    );
    const view = await render(subject(false));
    expect(timing).toHaveBeenCalledTimes(1);
    expect(timing).toHaveBeenLastCalledWith(
      expect.anything(),
      expect.objectContaining({ duration: 120, useNativeDriver: true, isInteraction: false }),
    );
    await view.rerender(subject(true));
    expect(timing).toHaveBeenCalledTimes(1);
  });
  it('keeps reduced-motion feedback static and supports explicit close', async () => {
    const timing = jest.spyOn(Animated, 'timing');
    const close = jest.fn();
    const view = await render(picker({ onClose: close, onReply: null }));
    expect(timing).not.toHaveBeenCalled();
    await fireEvent.press(view.getByRole('button', { name: 'Close message actions' }));
    expect(close).toHaveBeenCalledTimes(1);
  });
});
