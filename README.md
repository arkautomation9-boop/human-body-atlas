# Human body atlas

Interactive 3D human anatomy in the browser: 2,831 separate parts, each with an explanation.

## Open it

Double-click `start.command` on a Mac or `start.bat` on Windows. Both need Python 3 (python.org). If you downloaded a ZIP, extract it first. Or run a web server in the `web` folder and open it. Opening `index.html` directly does not work, because browsers block local data files.

The app needs no internet connection. To put it on a website, upload the contents of `web`.

## Folders

- `web/` is the whole app: `index.html`, `style.css`, `app.js` (3D viewer), `groups.js` (systems, everyday groups, search words), `data/` (models and text), `vendor/` (three.js 0.188.0).
- `tools/` rebuilds `web/data` from `source-data/`. Edit `facts.txt` or `muscles.txt` to change explanations, then run `node tools/build-atlas.mjs`. In a fresh copy, first create the `build/` folder by running `node tools/convert.mjs <system>` once for each of: skin, muscular, skeletal, visceral, cardiovascular, nervous, joints, lymphatic.
- `source-data/` holds the downloaded models and text. `build/` holds intermediate files and is not in git.

## Limits

- Adult male body only. The source has no female reproductive organs.
- Models are simplified for the web. Structures vary between people.
- For learning only, not for diagnosis or treatment.

## Licence

Non-commercial use with credit: CC BY-NC-SA 4.0 for the whole. The limit comes from two models, the kidney (CC BY-NC 4.0) and the inner ear (CC BY-NC-SA 4.0). Without those two, the rest is CC BY-SA.

- "BodyParts3D - The Database Center for Life Science - CC-BY-SA 2.1 Japan"
- "Z-Anatomy - The open source atlas of anatomy - CC-BY-SA 4.0"
- Web exports: github.com/nqwrc/3d-anatomy and github.com/ArianArsenal/anatomy-explorer (skin)
- Cranial nerves: University of Dundee, CAHID, CC BY 4.0. White matter and Brainder: University of Washington.
- Descriptions: Wikipedia contributors, CC BY-SA 3.0
- three.js: MIT

Full notices: `source-data/NOTICE.txt`, `source-data/MODELS-LICENSE.txt`.
