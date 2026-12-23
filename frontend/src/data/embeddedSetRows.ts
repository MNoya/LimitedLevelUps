type SetRows = Record<string, unknown>[];

export const embeddedSetRowsScript = (rows: SetRows): string => {
  const json = JSON.stringify(rows).replace(/</g, "\\u003c");
  return `<script type="application/json" id="${ELEMENT_ID}">${json}</script>`;
};

export const takeEmbeddedSetRows = (): SetRows | null => {
  const element = document.getElementById(ELEMENT_ID);
  if (!element) {
    return null;
  }
  element.remove();
  const rows = JSON.parse(element.textContent ?? "[]") as SetRows;
  return rows.length > 0 ? rows : null;
};

const ELEMENT_ID = "set-rows";
