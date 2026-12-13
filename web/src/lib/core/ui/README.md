# Repainting `core/` without editing it

`core/` ships a default look, and that default is shadcn. For most projects it is the right answer and the way to change it is CSS: roughly a hundred custom properties in `app.css` carry the palette, and two descendant sites (`bleeps`, `mandalas`) have their own distinct identities without modifying a single vendored file.

That mechanism has a ceiling, and it is worth knowing where it is. Look at what decides a button's appearance:

```
base:    "... rounded-md text-sm font-medium transition-all gap-2 shadow-xs ..."
variant: "bg-primary text-primary-foreground hover:bg-primary/90"
size:    "h-9 px-4 py-2"
```

The `bg-*` and `text-*` classes resolve to variables, so a theme owns them. The **shape, rhythm, elevation, motion and type scale** are hardcoded utilities inside the component. If you need to own those, and an immersive or game UI does, variables will not get you there.

## The `#ui` alias

`web/package.json` maps `#ui/*` to `src/lib/shadcn/ui/*` (a subpath import, which SvelteKit 3 asks for instead of its `alias` option). Point it somewhere else and `core/` is painted by that instead:

```json
"imports": {
  "#ui/*": "./src/lib/game-ui/*"
}
```

It resolves to the same place the shadcn CLI writes (see `components.json`), so `shadcn-svelte add` keeps working untouched. App code (`src/routes`, `src/lib/ui`) is deliberately NOT routed through here: an app owns its own look already, and the point of the alias is that the INHERITED part speaks a narrow vocabulary somebody else can implement.

Nothing under `core/` needs editing. That is the whole point: `core/` is the part you inherit and should not have to fork to change how it looks.

## What a replacement has to provide

This is the contract, and it is short because the widely-used part is wrapped. Everything below is what `core/` imports through `#ui`:

| import                                   | used for                                                                                                       | notes                                                                                                                                                                                                                 |
| ---------------------------------------- | -------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `#ui/button/index.js` -> `{Button}`      | every action in `core/`                                                                                        | reached only through `core/ui/button`, so **you implement one component, not ten call sites**                                                                                                                         |
| `#ui/dialog/index.js` -> `* as Dialog`   | `Root`, `Content`, and `Portal`, `Title`, `Description`, `Header`, `Footer`, `Overlay` re-exported as they are | reached only through `core/ui/modal`, see the warning below. `Content` takes `portalProps`, `showCloseButton` and bits-ui's dialog props (focus and dismiss handlers), and must forward them: those are the behaviour |
| `#ui/card/index.js` -> `* as Card`       | `Root`, `Title`, `Description`                                                                                 | one call site                                                                                                                                                                                                         |
| `#ui/alert/index.js` -> `* as Alert`     | `Root`, `Title`, `Description`                                                                                 | one call site                                                                                                                                                                                                         |
| `#ui/avatar/index.js` -> `* as Avatar`   | `Root`, `AvatarImage`                                                                                          | one call site                                                                                                                                                                                                         |
| `#ui/popover/index.js` -> `* as Popover` | `Root`, `Trigger`, `Content`, `Arrow`                                                                          | one call site                                                                                                                                                                                                         |
| `#ui/spinner/index.js` -> `{Spinner}`    | loading states                                                                                                 | one call site                                                                                                                                                                                                         |

`Button` accepts `variant` (`default`, `outline`, `ghost`, `destructive`), `size` (`default`, `sm`, `icon`), `class`, `disabled`, `type`, `onclick`, children, the aria attributes listed in `core/ui/button/button.svelte`, `data-testid` and `data-dismiss`. That list is narrower than shadcn's on purpose: it is what `core/` uses, so it is what you have to build. Forward the aria attributes, `data-testid` and `data-dismiss` to the element that is clicked: dropping them is not a restyle, it is an unlabelled control, a broken end-to-end suite, and a dialog frame that cannot tell a Cancel from a Confirm (`data-dismiss` marks a dialog's way out, see the button).

**`core/` never imports `#lib/shadcn` itself**, only `#ui`: one import that bypasses the alias is one component the swap silently does not reach. `test/ui-kit-boundary.test.ts` enforces it.

`cn` is NOT in this table. It is `clsx` plus `tailwind-merge`, which is a Tailwind dependency rather than a UI-kit one, so `core/` takes it from `core/utils/tailwind` and a replacement kit does not have to supply it.

## The one thing not to reimplement

**`Dialog` is different from everything else in that table, and copying its API is not the job.** A dialog owns behaviour, not just paint: focus trapping, restoring focus to the right element after the exit animation, escape and interact-outside handling, and portalling into the correct overlay layer. Getting that wrong is an accessibility bug, and it is subtle enough that this template has already been bitten by it (see the portal comment in `core/ui/modal/modal.svelte`, which documents a bug where every modal silently portalled to `document.body`).

So `core/ui/modal` wraps `Dialog` and owns that behaviour, and eleven components use the wrapper rather than the kit. If your look needs a different modal, prefer changing what `core/ui/modal` RENDERS over supplying a new `#ui/dialog/index.js`, and if you do supply one, treat the behaviour as a specification rather than a detail.

A `Content` that draws its own way out (an X where core draws a Cancel) reads two attributes rather than guessing: `data-dismissable` on the content itself, set by a modal wrapper that says the dialog can be closed (where one does, its close control inside the content is the X), and `data-dismiss` on the buttons that are the dialog's way out (see the Button above). Forward `data-dismissable` like any other prop: shadcn's `Content` does, through its rest props.

## Adding to this

If something in `core/` starts importing a new component from `#ui`, add a row above. A contract that is not written down is one an implementer discovers by running the app and finding a hole.
