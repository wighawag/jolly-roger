import type {
	ConnectionFlowModal,
	ConnectionFlowViewComponent,
} from '../connection-flow-state';
import WaitingForConnection from './WaitingForConnection.svelte';
import Failure from './Failure.svelte';
import AddressNeeded from './AddressNeeded.svelte';
import Chooser from './Chooser.svelte';
import WalletPicker from './WalletPicker.svelte';
import ConfirmSignIn from './ConfirmSignIn.svelte';
import ChooseAccount from './ChooseAccount.svelte';
import WaitingForSignature from './WaitingForSignature.svelte';
import Popup from './Popup.svelte';
import WalletPrompt from './WalletPrompt.svelte';
import StopWaiting from './StopWaiting.svelte';
import NetworkSwitch from './NetworkSwitch.svelte';

/**
 * Core's view of each of the flow's modals: what `ConnectionFlow` renders for
 * a modal the app names no view for. Each takes the flow's state and whether
 * its modal shows (`ConnectionFlowViewProps`), like an app's view.
 */
export const CORE_VIEWS: Record<
	ConnectionFlowModal,
	ConnectionFlowViewComponent
> = {
	waitingForConnection: WaitingForConnection,
	failure: Failure,
	addressNeeded: AddressNeeded,
	chooser: Chooser,
	walletPicker: WalletPicker,
	confirmSignIn: ConfirmSignIn,
	chooseAccount: ChooseAccount,
	waitingForSignature: WaitingForSignature,
	popup: Popup,
	walletPrompt: WalletPrompt,
	stopWaiting: StopWaiting,
	networkSwitch: NetworkSwitch,
};
