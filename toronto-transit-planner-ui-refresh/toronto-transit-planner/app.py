from __future__ import annotations

import json
from datetime import datetime, UTC
from pathlib import Path
from typing import Any

from flask import Flask, jsonify, render_template, request

BASE_DIR = Path(__file__).resolve().parent
DATA_DIR = BASE_DIR / "data"
SCENARIO_DIR = DATA_DIR / "scenarios"
CITIES_FILE = DATA_DIR / "cities.json"

app = Flask(__name__)


def read_json(path: Path) -> Any:
    with path.open("r", encoding="utf-8") as f:
        return json.load(f)


def write_json(path: Path, payload: Any) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    with path.open("w", encoding="utf-8") as f:
        json.dump(payload, f, indent=2)


def load_cities() -> dict[str, Any]:
    return read_json(CITIES_FILE)


def get_city_or_404(city_id: str) -> dict[str, Any]:
    cities = load_cities()
    city = cities.get(city_id)
    if not city:
        return {}
    return city


@app.route("/")
def index() -> str:
    return render_template("index.html")


@app.route("/api/health")
def health() -> Any:
    return jsonify({"status": "ok"})


@app.route("/api/cities")
def list_cities() -> Any:
    return jsonify(load_cities())


@app.route("/api/cities/<city_id>/map-data")
def city_map_data(city_id: str) -> Any:
    city = get_city_or_404(city_id)
    if not city:
        return jsonify({"error": f"Unknown city '{city_id}'"}), 404

    city_dir = DATA_DIR / city_id
    payload = {
        "city": city,
        "bounds": read_json(city_dir / "bounds.geojson"),
        "existing_routes": read_json(city_dir / "existing_routes.geojson"),
        "points_of_interest": read_json(city_dir / "points_of_interest.geojson"),
    }
    return jsonify(payload)


@app.route("/api/scenarios", methods=["GET"])
def list_scenarios() -> Any:
    city_id = request.args.get("city", "toronto").strip().lower()
    scenario_file = SCENARIO_DIR / f"{city_id}.json"

    if not scenario_file.exists():
        return jsonify([])

    return jsonify(read_json(scenario_file))


@app.route("/api/scenarios", methods=["POST"])
def save_scenario() -> Any:
    payload = request.get_json(force=True)

    city_id = str(payload.get("city_id", "")).strip().lower()
    name = str(payload.get("name", "")).strip()
    geometry = payload.get("geometry")
    stops = payload.get("stops", [])
    metrics = payload.get("metrics", {})

    if not city_id or not name or not geometry:
        return jsonify({"error": "city_id, name, and geometry are required."}), 400

    if not get_city_or_404(city_id):
        return jsonify({"error": f"Unknown city '{city_id}'"}), 404

    scenario_file = SCENARIO_DIR / f"{city_id}.json"
    scenarios = read_json(scenario_file) if scenario_file.exists() else []

    scenario = {
        "id": f"{city_id}-{int(datetime.now(UTC).timestamp())}",
        "city_id": city_id,
        "name": name,
        "geometry": geometry,
        "stops": stops,
        "metrics": metrics,
        "created_at": datetime.now(UTC).isoformat(),
    }

    scenarios.append(scenario)
    write_json(scenario_file, scenarios)

    return jsonify(scenario), 201


if __name__ == "__main__":
    app.run(debug=True)
