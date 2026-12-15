# Factory Code

## Pre-launch compatibility

Factory Code has not launched. Breaking changes are fine. When replacing a
format or API, update the implementation, examples, tests and docs together.
Remove obsolete code instead of maintaining compatibility layers.

For the Open Factory Spec migration, target `0.2.0` directly. Skip the
`0.1` parser, dual-version support and automatic migration tooling. Report
unsupported manifests clearly so a project never silently skips its factory.

Keep existing user data and external repositories intact unless the user
explicitly asks to change them.

## Background agent work

Keep user-initiated agent work visible in Agent activity across projects,
threads, panel changes and reloads. Let users continue unrelated work and
disable only conflicting actions. Show observable progress, offer cancellation
when supported and keep results or recovery actions discoverable without
stealing focus. Test leaving the originating view, doing other work and
returning after completion or failure.
