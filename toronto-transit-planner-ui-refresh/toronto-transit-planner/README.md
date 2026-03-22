# Toronto Transit Planner

Toronto-first transit planning MVP built with Flask and Leaflet.

## What changed in this build

This version tightens the Toronto map view and changes the interface from a plain sidebar into a floating control panel with chunkier, block-style controls. The goal is to make route sketching easier and keep the map readable while you draw.

Included live layers:
- Subway and LRT
- Streetcar routes
- Bus routes

The app still keeps a small local fallback network file so the interface does not break if the live service is unavailable.

## Features

- Toronto-only planning scope
- Live TTC network overlays with toggles
- Cleaner block-style UI for drawing
- Draw proposed routes
- Add stops manually
- Auto-calculate route length, stop count, and average stop spacing
- Save scenarios locally as JSON
- City registry ready for future expansion

## Run locally

### Mac or Linux

```bash
python -m venv .venv
source .venv/bin/activate
pip install -r requirements.txt
python app.py
```

### Windows

```bash
py -m venv .venv
.venv\Scripts\activate
pip install -r requirements.txt
python app.py
```

Then open `http://127.0.0.1:5000`.

## Edit it in Visual Studio Code

This project is easiest to edit in **Visual Studio Code**, not full Visual Studio.

1. Open VS Code.
2. Click **File > Open Folder**.
3. Open the `toronto-transit-planner` folder.
4. Open a terminal inside VS Code.
5. Create the virtual environment and install requirements.
6. Run `python app.py` in the terminal.

A `.vscode/launch.json` file is included, so you can also run it from the **Run and Debug** panel in VS Code.

## Main files to edit

- `templates/index.html` for layout
- `static/css/styles.css` for styling
- `static/js/app.js` for map behavior
- `data/cities.json` for city settings and future expansion
- `app.py` for backend routes

## Notes

- Internet access is required in the browser for the official TTC layers to appear.
- The Toronto config for live layers is stored in `data/cities.json`.
- To add another city later, add a new entry in `data/cities.json` and a matching folder under `data/<city-id>/`.
