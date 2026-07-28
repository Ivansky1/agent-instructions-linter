# Project Instructions

## Hard rules

- Never commit secrets to the repository.
- Always run the test suite before opening a pull request.

## Style guidance

Prefer small, focused functions. For example, split a function that both
fetches data and formats it into two functions: one that fetches, one that
formats.

```js
// good
function fetchUser(id) { /* ... */ }
function formatUser(user) { /* ... */ }
```

## Commit messages

Use the imperative mood, e.g. "Fix login bug" rather than "Fixed login bug".
