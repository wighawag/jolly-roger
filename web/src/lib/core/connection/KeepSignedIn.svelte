<script lang="ts">
	import type {SignInChoice, SignInKind} from './sign-in-choice';

	interface Props {
		/** The app's choice; nothing is rendered without one. */
		choice: SignInChoice | undefined;
		kind: SignInKind;
	}

	let {choice, kind}: Props = $props();

	const keep = $derived(choice?.keep);
</script>

<!-- "Do not ask again on this device": whether this kind of sign-in is kept
     (see ./sign-in-choice). Not kept, a reload asks to sign in again and the
     account data is unreadable on this device until then. -->
{#if choice && $keep}
	<label
		class="flex items-center gap-2 text-sm text-muted-foreground"
		data-testid="keep-signed-in-{kind}"
	>
		<input
			type="checkbox"
			class="h-4 w-4"
			checked={$keep[kind]}
			onchange={(event) => choice.set(kind, event.currentTarget.checked)}
		/>
		{kind === 'wallet'
			? 'Do not ask again on this device'
			: 'Keep me signed in on this device'}
	</label>
{/if}
