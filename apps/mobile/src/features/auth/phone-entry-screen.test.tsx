import { fireEvent, render } from '@testing-library/react-native';

import { PhoneEntryScreen } from './phone-entry-screen';

describe('<PhoneEntryScreen />', () => {
  it('submits a valid Indian phone number in E.164 form', async () => {
    const onBack = jest.fn();
    const onContinue = jest.fn();
    const view = await render(
      <PhoneEntryScreen onBack={onBack} onContinue={onContinue} onSwitchMethod={jest.fn()} />,
    );
    const continueButton = view.getByRole('button', { name: 'Continue' });

    expect(continueButton).toBeDisabled();

    await fireEvent.changeText(view.getByLabelText('Phone number'), '98765 43210');

    expect(view.getByRole('button', { name: 'Continue' })).toBeEnabled();
    await fireEvent.press(view.getByRole('button', { name: 'Continue' }));

    expect(onContinue).toHaveBeenCalledWith('+919876543210');
  });

  it('keeps continuation disabled for an invalid number', async () => {
    const onContinue = jest.fn();
    const view = await render(
      <PhoneEntryScreen onBack={jest.fn()} onContinue={onContinue} onSwitchMethod={jest.fn()} />,
    );

    await fireEvent.changeText(view.getByLabelText('Phone number'), '123');
    await fireEvent.press(view.getByRole('button', { name: 'Continue' }));

    expect(onContinue).not.toHaveBeenCalled();
  });

  it('announces request failures and prevents duplicate submissions', async () => {
    const view = await render(
      <PhoneEntryScreen
        errorMessage="Couldn’t send a code right now."
        isSubmitting
        onBack={jest.fn()}
        onContinue={jest.fn()}
        onSwitchMethod={jest.fn()}
      />,
    );

    expect(view.getByRole('alert')).toHaveTextContent('Couldn’t send a code right now.');
    expect(view.getByRole('button', { name: 'Sending code' })).toBeDisabled();
  });

  it('offers email authentication as an alternative', async () => {
    const onSwitchMethod = jest.fn();
    const view = await render(
      <PhoneEntryScreen
        onBack={jest.fn()}
        onContinue={jest.fn()}
        onSwitchMethod={onSwitchMethod}
      />,
    );

    await fireEvent.press(view.getByRole('button', { name: 'Use email instead' }));

    expect(onSwitchMethod).toHaveBeenCalledTimes(1);
  });
});
