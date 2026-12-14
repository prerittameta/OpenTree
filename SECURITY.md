# Security

Open Tree holds details about real relatives, so a leak matters here more than in most projects.

## Reporting a leak or a weakness

Please report it privately, not in a public issue.

Use GitHub's private vulnerability reporting: open the **Security** tab of this repository and choose **Report a vulnerability**. The report goes to the repository owner, [prerittameta](https://github.com/prerittameta), and nobody else sees it.

Say what you saw, where, and how to see it again. If you found a person's details readable by someone who should not read them, say who could read what. Do not copy more of other people's data than you need to show the problem.

## What counts

- A detail a relative can read that the access rules in [docs/database.md](docs/database.md) say they may not.
- A secret in the repository or its history: a database password, a secret key, a session.
- A way to run script in the app, or to take over someone's sign-in.

The publishable key and the project address in the code are meant to be public. They open nothing without a sign-in.

## What to expect

This is a small project run by one person. A report is read and answered, and a fix for a leak comes before anything else.
