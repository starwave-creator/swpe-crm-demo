# CRM Demo

Interactive demo of a web-based CRM for small teams: contact and customer follow-up, tasks, KPIs with traffic-light status, team calendar, reports and role-based access.

**Live demo:** https://starwave-creator.github.io/swpe-crm-demo/

## How to try it

1. Open the link above.
2. Pick a test user: Administrator, Owner, Front desk 1, Front desk 2 or Sales.
3. Administrator and Owner ask for a verification code: `123456`.

> The interface of the demo is in Spanish.

## What it is and what it is not

- **It contains no real data.** All names, numbers and texts are fictional, and the starting point is empty.
- **Everything is stored only in your browser** (local storage). Nothing is sent to any server, and you can wipe it by clearing the site data.
- **It is a static site**: no installation or build step. To run it locally, serve this folder with any static server (for example `python -m http.server`) and open `http://localhost:8000/`. Opening `index.html` by double-click does not work because it uses JavaScript modules.
- This is a demonstration build. The full source code is not published in this repository.

## License

All rights reserved. See [LICENSE](LICENSE).
