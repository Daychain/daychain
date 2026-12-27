# Your API

Notes over HTTP. They are kept in `data/notes.json`.

| Request | Does |
|---|---|
| `GET /notes` | Lists all notes, the newest first |
| `POST /notes` with `{ "text": "..." }` | Adds one and answers with it |
| `DELETE /notes/<id>` | Removes one |
| `GET /health` | Says whether the API is up |

- `npm start` starts it at http://localhost:3000. Another port: `PORT=8080 npm start`. Another place for the file: `DATA=/some/folder npm start`.
- `npm test` checks it.
