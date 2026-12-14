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
