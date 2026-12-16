# Project Factory Studio

A project owner can edit the Review gate, inspect the proposed change before writing it and reopen the saved factory.

## Sub-features

- `studio-open` opens the project’s Review stage from each editor entry.
- `studio-review` previews an approval question without changing the saved file.
- `studio-save` writes the project manifest and restores the edit after reload.

## How to get to it (user POV)

- Choose Open Factory Studio in the Factory tab of the right panel.
- Open the full Blueprint with Ctrl+Shift+B, then choose Open Factory Studio.
- Choose Toggle thread details, then Edit factory.
- Press Ctrl+Shift+E.
- Press Ctrl+K, enter `>Edit factory` and press Enter.

## Driving it with Playwright

Preconditions: Use the [baseline](README.md#baseline-preconditions) with the Factory tab visible and the project’s original Review question saved.

- **Open the editor.** Run `"$verify" studio`. It visits all five entries in order, returning through Activity between them. Check `panel`, `blueprint`, `details`, `shortcut` and `palette` captures. Each Approval question field should say “Run the verification suite?”
- **Review.** The same `"$verify" studio` run changes Approval question to “Ready to test?” and chooses Review changes. In `review.png` expect the proposed change and Save factory. The helper checks the file is still byte-for-byte identical to its original contents.
- **Save and reopen.** The last part of `"$verify" studio` chooses Save factory and waits for Factory saved. Compare `before.yaml` and `after.yaml` for the Review gate change in `todo-app/factory/factory.yaml`. Check `reopened.png` for “Ready to test?” after reload and Ctrl+Shift+E.

## Gotchas

- Use the project editor. Global defaults targets a different factory.
- Existing runs keep their original question. Verify the saved change in the reopened editor. The original conversation must still be waiting without new entries.
