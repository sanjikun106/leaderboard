# Leaderbaord

A static GitHub Pages leaderboard with persistent data.

## How persistence works

GitHub Pages cannot write files by itself. This app keeps `data/leaderboard.json` in the repo and updates it through the GitHub Contents API.

- Viewers only fetch the public JSON file.
- The owner opens `Owner deck`, enters a GitHub token locally, edits scores, adds contenders, and saves.
- The token is stored only in the owner's browser local storage. It is not committed or shipped in the site.

## Owner token

Create a fine-grained GitHub token for `sanjikun106/leaderboard` with repository Contents read/write access. Paste it into the Owner deck and click `Unlock`.

## Deploy

This repo is designed to deploy from the `main` branch root on GitHub Pages.
