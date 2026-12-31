/** What "continue on another device" says. An app has its own for any of them. */
export type DeviceLinkWords = {
	/** The line in the account menu. */
	menu: string;
	title: string;
	intro: string;
	/** The warning over the link: its first words, then the rest. */
	warning: string;
	warningDetail: string;
	copy: string;
	copied: string;
	/** In place of the link, where nobody has played yet. */
	noPlayer: string;
	others: string;
	playAs: string;
	/** A private link was opened where there is another player. */
	otherTitle: string;
	otherIntro: string;
	accept: string;
	stay: string;
	/** A private link lost a part. */
	brokenTitle: string;
	brokenIntro: string;
	/** The link could not be given, or the player not changed. */
	failed: string;
};

export const DEVICE_LINK_WORDS: DeviceLinkWords = {
	menu: 'Continue on another device',
	title: 'Continue on another device',
	intro: 'Open your private link there, and you go on as the same player.',
	warning: 'This link is for you only.',
	warningDetail: 'Whoever has it can play as you.',
	copy: 'Copy my private link',
	copied: 'Copied. Open it over there',
	noPlayer: 'Your private link will be here once you have started.',
	others: 'Other players on this device',
	playAs: 'Play as this one',
	otherTitle: 'This browser already has a player',
	otherIntro:
		'The link you opened is for another one. Yours is kept: go back to it any time from the menu.',
	accept: 'Play as the one in the link',
	stay: 'Stay as I am',
	brokenTitle: 'That private link is not complete',
	brokenIntro: 'A part of it was lost. Copy it again, and open it here.',
	failed: 'That did not work. Reload the page, and try again.',
};
