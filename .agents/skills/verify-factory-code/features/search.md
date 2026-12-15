# Thread search and run history

A user can find an existing run by its title or a phrase from an agent reply and return to the waiting conversation from a blank thread.

## Sub-features

- `search-title` locates a thread from the sidebar and command palette.
- `search-message` finds a matching excerpt and distinguishes an empty result.
- `history-filter` filters the run list and reopens the original run.

## How to get to it (user POV)

- Type in the Search threads combobox in the sidebar, or use Ctrl+K to search directly for a thread title.
- Choose Search, press Ctrl+F or open Ctrl+K and run `>Search threads`.
- Choose Run history, press Ctrl+Alt+H or open Ctrl+K and run `>Run history`.

## Driving it with Playwright

Preconditions: Use the [baseline](README.md#baseline-preconditions). The Developer reply contains “repeated submissions”. Each route starts with Ctrl+Shift+N and an empty Message composer.

- **Search messages.** Run `"$verify" search`. For the button, shortcut and palette command, “unmatched-589127” in Search threads and messages produces “No matching threads.” Replacing it with “repeated submissions” shows the matching excerpt. Select Fix duplicate todos and expect the approval card.
- **Find by title.** The same `"$verify" search` run types “duplicate todos” in the sidebar and selects the matching option. It also types “Fix duplicate todos” directly into the command palette and presses Enter. Check the `sidebar` and `direct` captures and their `-opened` counterparts.
- **Filter history.** Run `"$verify" history`. Each entry opens Filter history. “unmatched-589127” gives “No matching runs.” Replacing it with “duplicate todos” restores the waiting run. Choose it and expect “Run the verification suite?” again.

## Gotchas

- The sidebar exposes an option, while Search and Run history expose buttons inside a dialog. Scope the result to avoid accidentally clicking the existing sidebar thread.
- Compare `button`, `shortcut` and `palette` captures with their `-empty` and `-opened` states for both commands. The run must remain waiting with unchanged entries. The baseline includes no archived threads.
