# T.O.W.L Discord Bot

Sanitized application source for the T.O.W.L Discord bot. Runtime credentials and mutable service data are deliberately excluded from version control.

## Rebuild

1. Install a supported Node.js runtime.
2. Run `npm ci`.
3. Create a protected runtime `.env` outside version control.
4. Copy `config.example.json` to `config.json`, populate required runtime values securely, and keep it mode `0600`.
5. Start the application with `npm start`.

Never commit `.env`, `config.json`, credentials, keys, databases, dumps, archives, backups, logs, or runtime state.
