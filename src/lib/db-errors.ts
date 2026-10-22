// Übersetzt Datenbankfehler in verständliche Meldungen für die Oberfläche.
export function describeDbError(error: { code?: string; message?: string } | null | undefined): string {
  if (!error) return "Unbekannter Fehler.";
  switch (error.code) {
    case "42501":
      return "Dafür fehlt dir die Berechtigung.";
    case "40001":
      return "Der Datensatz wurde zwischenzeitlich von jemand anderem geändert. Bitte Seite neu laden.";
    case "23505":
      return "Ein solcher Eintrag existiert bereits.";
    case "23503":
      return "Der Eintrag verweist auf Daten, die nicht (mehr) existieren.";
    case "23514":
      return "Die Eingabe ist ungültig.";
    default:
      return "Die Änderung konnte nicht gespeichert werden.";
  }
}
