"""Erzeugt die App-Icons der PWA aus dem Original-Gruppenlogo.

Das Logo wird nur proportional verkleinert und mittig auf eine weiße Fläche
gesetzt (kein Zuschnitt, keine Farb- oder Formänderung). Sobald ein offizielles
quadratisches App-Icon vorliegt, ersetzt es diese Dateien.
Aufruf: python3 scripts/make-app-icons.py
"""
from pathlib import Path
from PIL import Image

ROOT = Path(__file__).resolve().parent.parent
SRC = ROOT / "public/brand/original/rm-unternehmensgruppe.jpeg"
OUT = ROOT / "public/icons"

def icon(size: int, safe: float, name: str) -> None:
    logo = Image.open(SRC).convert("RGB")
    box = int(size * safe)
    scale = min(box / logo.width, box / logo.height)
    resized = logo.resize((round(logo.width * scale), round(logo.height * scale)), Image.LANCZOS)
    canvas = Image.new("RGB", (size, size), "white")
    canvas.paste(resized, ((size - resized.width) // 2, (size - resized.height) // 2))
    canvas.save(OUT / name, optimize=True)

OUT.mkdir(parents=True, exist_ok=True)
icon(192, 0.92, "icon-192.png")
icon(512, 0.92, "icon-512.png")
icon(512, 0.72, "icon-maskable-512.png")  # Sicherheitszone für runde/maskierte Icons
icon(180, 0.92, "apple-touch-icon.png")
