/* Reversible local presentation. Never submits forms, uploads files or changes academic records. */
(() => {
  let preferences = PortalSettings.normalize(null),
    undo = [],
    mounted = null,
    pending = false,
    trackerKey = null,
    trackerRun = 0;
  const mark = (node, name) => {
    if (!node.classList.contains(name)) {
      node.classList.add(name);
      undo.push(() => node.classList.remove(name));
    }
  };
  const own = (node, parent, before = null) => {
    parent.insertBefore(node, before);
    undo.push(() => node.remove());
    return node;
  };
  function move(node, parent) {
    const marker = document.createComment("CUI original");
    node.before(marker);
    parent.append(node);
    undo.push(() => {
      if (marker.parentNode) marker.replaceWith(node);
    });
  }
  function wrap(node, name) {
    const box = document.createElement("div");
    box.className = name;
    const marker = document.createComment("CUI original");
    node.before(marker, box);
    box.append(node);
    undo.push(() => {
      if (marker.parentNode) marker.replaceWith(node);
      box.remove();
    });
    return box;
  }
  const text = (node) => (node?.textContent || "").replace(/\s+/g, " ").trim();
  const el = (tag, name, value) => {
    const node = document.createElement(tag);
    if (name) node.className = name;
    if (value) node.textContent = value;
    return node;
  };
  const encoder = new TextEncoder();
  let crcTable = null;
  const bytes = (value) =>
    value instanceof Uint8Array ? value : new Uint8Array(value);
  const write16 = (view, offset, value) =>
    view.setUint16(offset, value & 0xffff, true);
  const write32 = (view, offset, value) =>
    view.setUint32(offset, value >>> 0, true);
  const crc32 = (value) => {
    if (!crcTable) {
      crcTable = new Uint32Array(256);
      for (let i = 0; i < 256; i++) {
        let code = i;
        for (let bit = 0; bit < 8; bit++)
          code = code & 1 ? 0xedb88320 ^ (code >>> 1) : code >>> 1;
        crcTable[i] = code >>> 0;
      }
    }
    let crc = 0xffffffff;
    for (const byte of value) crc = crcTable[(crc ^ byte) & 0xff] ^ (crc >>> 8);
    return (crc ^ 0xffffffff) >>> 0;
  };
  const dosTime = (date) =>
    ((date.getHours() & 0x1f) << 11) |
    ((date.getMinutes() & 0x3f) << 5) |
    ((Math.floor(date.getSeconds() / 2) & 0x1f) >>> 0);
  const dosDate = (date) =>
    (((Math.max(1980, date.getFullYear()) - 1980) & 0x7f) << 9) |
    (((date.getMonth() + 1) & 0x0f) << 5) |
    (date.getDate() & 0x1f);
  const zipStore = (entries) => {
    const local = [];
    const central = [];
    let offset = 0;
    for (const entry of entries) {
      const name = encoder.encode(entry.name);
      const data = bytes(entry.data);
      const localHeader = new ArrayBuffer(30);
      const localView = new DataView(localHeader);
      write32(localView, 0, 0x04034b50);
      write16(localView, 4, 20);
      write16(localView, 6, 0);
      write16(localView, 8, 0);
      write16(localView, 10, dosTime(entry.date));
      write16(localView, 12, dosDate(entry.date));
      write32(localView, 14, entry.crc);
      write32(localView, 18, data.byteLength);
      write32(localView, 22, data.byteLength);
      write16(localView, 26, name.byteLength);
      write16(localView, 28, 0);
      local.push(localHeader, name, data);
      const centralHeader = new ArrayBuffer(46);
      const centralView = new DataView(centralHeader);
      write32(centralView, 0, 0x02014b50);
      write16(centralView, 4, 20);
      write16(centralView, 6, 20);
      write16(centralView, 8, 0);
      write16(centralView, 10, 0);
      write16(centralView, 12, dosTime(entry.date));
      write16(centralView, 14, dosDate(entry.date));
      write32(centralView, 16, entry.crc);
      write32(centralView, 20, data.byteLength);
      write32(centralView, 24, data.byteLength);
      write16(centralView, 28, name.byteLength);
      write16(centralView, 30, 0);
      write16(centralView, 32, 0);
      write16(centralView, 34, 0);
      write16(centralView, 36, 0);
      write32(centralView, 38, 0);
      write32(centralView, 42, offset);
      central.push(centralHeader, name);
      offset += 30 + name.byteLength + data.byteLength;
    }
    const centralOffset = offset;
    const centralSize = central.reduce(
      (size, part) => size + bytes(part).byteLength,
      0,
    );
    const end = new ArrayBuffer(22);
    const endView = new DataView(end);
    write32(endView, 0, 0x06054b50);
    write16(endView, 4, 0);
    write16(endView, 6, 0);
    write16(endView, 8, entries.length);
    write16(endView, 10, entries.length);
    write32(endView, 12, centralSize);
    write32(endView, 16, centralOffset);
    write16(endView, 20, 0);
    return new Blob([...local, ...central, end], { type: "application/zip" });
  };
  function destroy() {
    for (const action of undo.reverse()) action();
    undo = [];
    mounted = null;
    trackerKey = null;
    trackerRun++;
  }
  function ecard(main) {
    if (!/studentecard\.aspx$/i.test(location.pathname)) return;

    const actions = [
      ...main.querySelectorAll(
        'a, button, input[type="button"], input[type="submit"]',
      ),
    ].filter((action) => {
      const label = (action.value || action.textContent || "")
        .replace(/\s+/g, " ")
        .trim();

      return /^(Print E-Card|Download as PDF)$/i.test(label);
    });

    const candidates = [
      ...main.querySelectorAll("div,section,article,table"),
    ].filter(
      (node) =>
        /student\s*card/i.test(text(node)) &&
        node.querySelectorAll("img,canvas").length >= 2 &&
        !node.closest(".cp-profile-card") &&
        !actions.some((action) => node.contains(action)),
    );

    const cards = candidates.filter(
      (node) =>
        !candidates.some((other) => other !== node && node.contains(other)),
    );

    for (const card of cards) {
      mark(card, "cp-original-ecard");
    }

    for (const action of actions) {
      mark(action, "button");
    }
  }
  function grids(main) {
    for (const table of main.querySelectorAll("table")) {
      if (
        table.closest(
          ".cp-original-ecard,.cp-profile-card,.cp-customizer-host",
        ) ||
        table.parentElement.closest("table")
      )
        continue;
      const rows = [...table.rows];
      const heading = rows.find(
        (row) =>
          row.cells.length >= 3 &&
          /course|serial|daytitle|faculty|obtained|venue|credit|project\s*title/i.test(
            text(row),
          ),
      );
      if (!heading && !table.matches("table.Grid,table.grid-table")) continue;
      if (table.classList.contains("cp-data-grid")) continue;
      mark(table, "cp-data-grid");
      for (const row of rows) {
        if (row === heading) mark(row, "cp-grid-head");
        if (row.cells.length === 1 && row.cells[0].colSpan > 1)
          mark(row, "cp-grid-section");
      }
      if (/qamarks|quiz|assignmentmarks/i.test(location.pathname)) {
        for (const nested of table.querySelectorAll("table")) {
          const cells = [...nested.querySelectorAll("td")];
          const fills = cells.filter((cell) => {
            const color = (
              cell.getAttribute("bgcolor") ||
              cell.style.backgroundColor ||
              ""
            )
              .toLowerCase()
              .replace(/\s/g, "");
            return (
              color &&
              ![
                "black",
                "#000",
                "#000000",
                "transparent",
                "rgb(0,0,0)",
              ].includes(color)
            );
          });
          if (fills.length) {
            mark(nested, "cp-score-track");
            for (const cell of fills) mark(cell, "cp-score-fill");
          }
        }
      }
      if (!table.parentElement.classList.contains("cp-table-scroll")) {
        const box = wrap(table, "cp-table-scroll");
        box.tabIndex = 0;
        box.setAttribute("role", "region");
        box.setAttribute("aria-label", "Scrollable data table");
      }
    }
  }
  function files(main) {
    for (const input of main.querySelectorAll("input[type=file]")) {
      if (input.closest(".cp-file-drop,.cp-original-ecard")) continue;
      const uploadTable = input.closest("table");
      if (uploadTable) mark(uploadTable, "cp-upload-table");
      const zone = wrap(input, "cp-file-drop");
      const title = own(
        el("strong", null, "Drop your assignment file here"),
        zone,
        input,
      );
      own(
        el(
          "p",
          null,
          "or use the original file chooser below. Review your selection, then use Upload File.",
        ),
        zone,
        input,
      );
      const output = own(el("div", "cp-file-preview"), zone);
      output.setAttribute("role", "status");
      output.setAttribute("aria-live", "polite");
      let urls = [];
      function preview() {
        for (const url of urls) URL.revokeObjectURL(url);
        urls = [];
        output.replaceChildren();
        const selected = [...input.files];
        if (!selected.length) {
          output.textContent = "No file selected";
          return;
        }
        for (const file of selected) {
          const card = el("div", "cp-file-item");
          card.append(
            el("strong", null, file.name),
            el(
              "span",
              null,
              `${(file.size / 1048576).toFixed(2)} MB · ${file.type || "File"}`,
            ),
          );
          if (file.type === "application/pdf") {
            const url = URL.createObjectURL(file);
            urls.push(url);
            const link = el("a", null, "Open PDF preview ↗");
            link.href = url;
            link.target = "_blank";
            link.rel = "noopener noreferrer";
            card.append(link);
          }
          if (
            ["image/png", "image/jpeg", "image/webp", "image/gif"].includes(
              file.type,
            )
          ) {
            const url = URL.createObjectURL(file);
            urls.push(url);
            const image = el("img");
            image.src = url;
            image.alt = "Selected file preview";
            card.append(image);
          }
          output.append(card);
        }
      }
      function drag(event) {
        event.preventDefault();
        zone.classList.add("cp-dragging");
      }
      function leave(event) {
        if (!zone.contains(event.relatedTarget))
          zone.classList.remove("cp-dragging");
      }
      function drop(event) {
        event.preventDefault();
        event.stopPropagation();
        zone.classList.remove("cp-dragging");
        const selected = event.dataTransfer?.files;
        if (!selected?.length) return;
        if (!input.multiple && selected.length !== 1) {
          output.textContent = "Choose one file for this assignment.";
          return;
        }
        // Native FileList is retained, including the input's ID/name and server handler.
        const accept = (input.accept || "")
          .toLowerCase()
          .split(",")
          .map((s) => s.trim())
          .filter(Boolean);
        if (
          accept.length &&
          [...selected].some(
            (file) =>
              !accept.some((rule) =>
                rule.startsWith(".")
                  ? file.name.toLowerCase().endsWith(rule)
                  : rule.endsWith("/*")
                    ? file.type.startsWith(rule.slice(0, -1))
                    : file.type === rule,
              ),
          )
        ) {
          output.textContent =
            "This file type is not accepted by the original upload field.";
          return;
        }
        const transfer = new DataTransfer();
        for (const file of selected) transfer.items.add(file);
        input.files = transfer.files;
        input.dispatchEvent(new Event("change", { bubbles: true }));
      }
      input.addEventListener("change", preview);
      zone.addEventListener("dragover", drag);
      zone.addEventListener("dragenter", drag);
      zone.addEventListener("dragleave", leave);
      zone.addEventListener("drop", drop);
      preview();
      undo.push(() => {
        for (const url of urls) URL.revokeObjectURL(url);
        input.removeEventListener("change", preview);
        zone.removeEventListener("dragover", drag);
        zone.removeEventListener("dragenter", drag);
        zone.removeEventListener("dragleave", leave);
        zone.removeEventListener("drop", drop);
      });
    }
  }
  function courseContents(main) {
    if (!/courseportalcontentssummary\.aspx$/i.test(location.pathname)) return;
    if (main.querySelector(".cp-bulk-toolbar")) return;
    const sanitize = (name) =>
      (name || "")
        .replace(/[<>:"/\\|?*\x00-\x1f]/g, " ")
        .replace(/\s+/g, " ")
        .replace(/\.+$/g, "")
        .trim() || "content";
    const extension = (response, fallback) => {
      const fromName = (name) => {
        const match = /\.([a-z0-9]{1,12})$/i.exec(name || "");
        return match ? "." + match[1].toLowerCase() : "";
      };
      const disposition =
        response.headers.get("content-disposition") ||
        response.headers.get("Content-Disposition") ||
        "";
      const starred = /filename\*=UTF-8''([^;]+)/i.exec(disposition);
      const quoted = /filename="([^"]+)"/i.exec(disposition);
      const plain = /filename=([^;]+)/i.exec(disposition);
      const hintSource = starred?.[1] || quoted?.[1] || plain?.[1] || "";
      let hinted = hintSource;
      try {
        hinted = decodeURIComponent(hintSource);
      } catch {}
      const fromHint = fromName(hinted);
      if (fromHint) return fromHint;
      const type = (response.headers.get("content-type") || "")
        .split(";")[0]
        .trim()
        .toLowerCase();
      const map = {
        "application/pdf": ".pdf",
        "application/msword": ".doc",
        "application/vnd.openxmlformats-officedocument.wordprocessingml.document":
          ".docx",
        "application/vnd.ms-powerpoint": ".ppt",
        "application/vnd.openxmlformats-officedocument.presentationml.presentation":
          ".pptx",
        "application/vnd.ms-excel": ".xls",
        "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet":
          ".xlsx",
        "application/zip": ".zip",
        "text/plain": ".txt",
        "image/jpeg": ".jpg",
        "image/png": ".png",
        "image/webp": ".webp",
        "image/gif": ".gif",
      };
      return map[type] || fromName(fallback) || "";
    };
    const unique = (name, used) => {
      if (!used.has(name)) {
        used.add(name);
        return name;
      }
      const parsed = /^(.*?)(\.[^.]+)?$/.exec(name) || [];
      const base = parsed[1] || name;
      const ext = parsed[2] || "";
      let n = 2;
      let candidate = `${base} (${n})${ext}`;
      while (used.has(candidate)) candidate = `${base} (${++n})${ext}`;
      used.add(candidate);
      return candidate;
    };
    let table = main.querySelector("#DataContent_gvPortalSummary");
    let header = table?.rows?.[0] || null;
    if (!table || !header) {
      for (const candidate of main.querySelectorAll("table")) {
        const row = [...candidate.rows].find((entry) => {
          const labels = [...entry.cells].map(text);
          return (
            labels.some((label) => /download\s*files?/i.test(label)) &&
            labels.some((label) => /upload\s*date/i.test(label))
          );
        });
        if (!row) continue;
        table = candidate;
        header = row;
        break;
      }
    }
    if (!table || !header) return;
    const labels = [...header.cells].map(text);
    const titleIndex = Math.max(0, labels.findIndex((label) => /title/i.test(label)));
    const rows = [...table.rows]
      .filter((row) => row !== header && row.cells.length)
      .map((row) => ({
        row,
        link:
          row.querySelector('a[href*="DownloadFile.aspx" i]') ||
          row.cells[
            labels.findIndex((label) => /download\s*files?/i.test(label))
          ]?.querySelector('a[href*="DownloadFile.aspx" i]'),
      }))
      .filter((entry) => entry.link);
    if (!rows.length) return;
    const toolbar = own(el("div", "cp-bulk-toolbar"), table.parentNode, table);
    const count = own(el("span", "cp-bulk-count", "0 selected"), toolbar);
    const button = own(
      el("button", "cp-bulk-download", "Download selected as ZIP"),
      toolbar,
    );
    button.type = "button";
    button.disabled = true;
    const status = own(el("span", "cp-bulk-status"), toolbar);
    status.setAttribute("role", "status");
    status.setAttribute("aria-live", "polite");
    const checkHead = own(el("th", "cp-bulk-check-col"), header, header.firstChild);
    const selectAll = own(el("input"), checkHead);
    selectAll.type = "checkbox";
    selectAll.setAttribute("aria-label", "Select all course contents");
    const entries = rows.map(({ row, link }) => {
      const cell = own(el("td", "cp-bulk-check-col"), row, row.firstChild);
      const box = own(el("input"), cell);
      box.type = "checkbox";
      const titleCell =
        row.cells[Math.min(row.cells.length - 1, titleIndex + 1)] || row.cells[1];
      box.setAttribute(
        "aria-label",
        `Select ${sanitize(text(titleCell)) || "course content"}`,
      );
      return { row, link, box, titleCell };
    });
    const sync = () => {
      const selected = entries.filter((entry) => entry.box.checked).length;
      count.textContent = `${selected} selected`;
      button.disabled = !selected;
      selectAll.indeterminate = selected > 0 && selected < entries.length;
      selectAll.checked = selected === entries.length;
    };
    const onSelectAll = () => {
      for (const entry of entries) entry.box.checked = selectAll.checked;
      sync();
    };
    const onDownload = async () => {
      const picked = entries.filter((entry) => entry.box.checked);
      if (!picked.length) {
        status.textContent = "Select at least one file.";
        return;
      }
      button.disabled = true;
      selectAll.disabled = true;
      for (const entry of entries) entry.box.disabled = true;
      status.textContent = "Preparing ZIP…";
      try {
        const files = [];
        const used = new Set();
        for (let i = 0; i < picked.length; i++) {
          status.textContent = `Downloading ${i + 1}/${picked.length}…`;
          const entry = picked[i];
          const response = await fetch(entry.link.href, { credentials: "include" });
          if (!response.ok)
            throw new Error(`Download failed (${response.status})`);
          const data = new Uint8Array(await response.arrayBuffer());
          const base = sanitize(text(entry.titleCell)) || `content-${i + 1}`;
          const ext = extension(response, entry.link.href);
          const name = unique(base + ext, used);
          files.push({
            name,
            data,
            crc: crc32(data),
            date: new Date(),
          });
        }
        const blob = zipStore(files);
        const url = URL.createObjectURL(blob);
        const anchor = own(el("a"), document.body);
        anchor.href = url;
        const selectedCourse = text(
          main.querySelector("#DataContent_ddlCourses, select[name*='ddlCourses' i]")
            ?.selectedOptions?.[0],
        ).trim();
        anchor.download =
          selectedCourse && !/^-select course-$/i.test(selectedCourse)
            ? `${sanitize(selectedCourse)}.zip`
            : "course-contents.zip";
        anchor.click();
        URL.revokeObjectURL(url);
        status.textContent = `Downloaded ${picked.length} files.`;
      } catch (error) {
        status.textContent = `Could not build ZIP: ${error.message || "Download failed."}`;
      } finally {
        selectAll.disabled = false;
        for (const entry of entries) entry.box.disabled = false;
        sync();
      }
    };
    selectAll.addEventListener("change", onSelectAll);
    button.addEventListener("click", onDownload);
    for (const entry of entries) entry.box.addEventListener("change", sync);
    undo.push(() => {
      selectAll.removeEventListener("change", onSelectAll);
      button.removeEventListener("click", onDownload);
      for (const entry of entries) entry.box.removeEventListener("change", sync);
    });
    sync();
  }

  function timetable(main) {
    if (!/timetable\.aspx$/i.test(location.pathname)) return;
    mark(main, "cp-timetable-page");
    const attribute = (node, key, value) => {
      const original = node.getAttribute(key);
      node.setAttribute(key, value);
      undo.push(() =>
        original === null
          ? node.removeAttribute(key)
          : node.setAttribute(key, original),
      );
    };
    const signature = (cell) =>
      text(cell) +
      "|" +
      [...cell.querySelectorAll("a")]
        .map(
          (a) =>
            (a.getAttribute("href") || "") +
            "|" +
            (a.getAttribute("onclick") || ""),
        )
        .join("|");
    for (const table of main.querySelectorAll("table.cp-data-grid")) {
      if (
        table.classList.contains("cp-timetable") ||
        !/monday|tuesday|wednesday/i.test(text(table))
      )
        continue;
      mark(table, "cp-timetable");
      const rows = [...table.rows],
        header =
          rows.find((row) => row.classList.contains("cp-grid-head")) || rows[0];
      if (header?.cells[0] && /^daytitle$/i.test(text(header.cells[0]))) {
        const original = header.cells[0].textContent;
        header.cells[0].textContent = "Day";
        undo.push(() => (header.cells[0].textContent = original));
      }
      for (const row of rows) {
        if (
          row === header ||
          !row.cells.length ||
          !/^(monday|tuesday|wednesday|thursday|friday|saturday|sunday)$/i.test(
            text(row.cells[0]),
          )
        )
          continue;
        const cells = [...row.cells].slice(1);
        if (
          cells.some((cell) => cell.rowSpan > 1 || cell.querySelector("table"))
        )
          continue;
        if (cells.length && cells.every((cell) => !text(cell))) {
          attribute(
            cells[0],
            "colspan",
            String(cells.reduce((n, cell) => n + cell.colSpan, 0)),
          );
          own(el("span", "cp-week-empty", "No classes scheduled"), cells[0]);
          for (const cell of cells.slice(1)) mark(cell, "cp-week-merged");
          continue;
        }
        for (let i = 0; i < cells.length; i++) {
          const cell = cells[i];
          if (!text(cell)) {
            own(el("span", "cp-week-gap", "–"), cell);
            continue;
          }
          // Merge only adjacent identical sessions. Keep original nodes in place for restore.
          let end = i,
            span = cell.colSpan;
          while (
            end + 1 < cells.length &&
            text(cells[end + 1]) &&
            signature(cells[end + 1]) === signature(cell)
          ) {
            span += cells[++end].colSpan;
          }
          if (end > i) {
            attribute(cell, "colspan", String(span));
            for (let n = i + 1; n <= end; n++) mark(cells[n], "cp-week-merged");
          }
          const slot = wrapContents(cell, "cp-class-slot");
          const title = own(
            el("span", "cp-class-title"),
            slot,
            slot.firstChild,
          );
          for (const node of [...slot.childNodes]) {
            if (node === title) continue;
            if (node.nodeName === "BR") break;
            move(node, title);
          }
          i = end;
        }
      }
    }
  }
  function wrapContents(node, name) {
    const box = el("div", name);
    own(box, node);
    for (const child of [...node.childNodes])
      if (child !== box) move(child, box);
    return box;
  }
  function panels(main) {
    const path = location.pathname.toLowerCase();
    if (/entrycoupon/.test(path)) mark(main, "cp-exam-page");
    if (/datesheet/.test(path)) mark(main, "cp-datesheet-page");
    for (const heading of main.querySelectorAll("h1,h2,h3,h4,strong")) {
      if (/important notice|no coupons|fee defaulters/i.test(text(heading))) {
        const parent = heading.closest("div,section,article");
        if (
          parent &&
          parent !== main &&
          !parent.classList.contains("content-box")
        )
          mark(parent, "cp-notice-panel");
      }
    }
    for (const table of main.querySelectorAll("table")) {
      if (table.closest(".cp-original-ecard,.cp-profile-card")) continue;
      if (
        !table.classList.contains("cp-result-summary") &&
        table.rows.length <= 2 &&
        /\bCGPA\s*:/i.test(text(table))
      ) {
        mark(table, "cp-result-summary");
        wrap(table, "cp-result-summary-panel");
      }
    }
    for (const box of main.querySelectorAll(".content-box")) {
      const heading = box.querySelector(".content-box-header");
      if (
        !box.classList.contains("cp-contact-settings") &&
        heading &&
        /cell.*email|profile settings|contact information/i.test(text(heading))
      ) {
        mark(box, "cp-contact-settings");
        for (const row of box.querySelectorAll("table tr")) {
          if (
            !row.querySelector(
              "input:not([type=hidden]):not([type=submit]):not([type=button]),select,textarea",
            ) ||
            row.cells.length < 2
          )
            continue;
          mark(row, "cp-field-row");
          const cells = [...row.cells];
          mark(cells[0], "cp-field-label");
          mark(cells[1], "cp-field-control");
          const group = own(el("div", "cp-field-controls"), cells[1]);
          for (const cell of cells.slice(1)) {
            if (cell !== cells[1]) mark(cell, "cp-field-empty");
            for (const node of [...cell.childNodes])
              if (node !== group) move(node, group);
          }
        }
      }
    }
  }
  function projects(main) {
    if (
      !/\/finalproject\/approvedprojects\.aspx$/i.test(location.pathname) ||
      main.querySelector(".cp-project-browser")
    )
      return;
    let table,
      header,
      titleIndex = -1,
      descriptionIndex = -1;
    for (const candidate of main.querySelectorAll("table")) {
      const row = [...candidate.rows].find((row) => {
        const labels = [...row.cells].map(text);
        return (
          labels.some((label) =>
            /project\s*title|project\s*name|^title$/i.test(label),
          ) &&
          labels.filter((label) =>
            /description|abstract|supervisor|domain|status|^s.?no|project\s*id|^title$|project\s*title/i.test(
              label,
            ),
          ).length >= 2
        );
      });
      if (!row) continue;
      const labels = [...row.cells].map(text);
      titleIndex = labels.findIndex((v) =>
        /project\s*title|project\s*name|^title$/i.test(v),
      );
      descriptionIndex = labels.findIndex((v) =>
        /description|abstract|detail/i.test(v),
      );
      table = candidate;
      header = row;
      break;
    }
    let sources = [],
      originals = [];
    if (table) {
      originals = [table];
      sources = [...table.rows]
        .filter(
          (row) =>
            row !== header &&
            row.cells.length >= header.cells.length &&
            text(row),
        )
        .map((row) => ({
          title: row.cells[titleIndex],
          fields: [...row.cells]
            .map((cell, index) => ({ cell, label: text(header.cells[index]) }))
            .filter((_, index) => index !== titleIndex),
          excerpt:
            descriptionIndex >= 0
              ? text(row.cells[descriptionIndex]).slice(0, 220)
              : "",
        }));
    } else
      for (const candidate of main.querySelectorAll("table")) {
        const rows = [...candidate.rows];
        const title = rows.find(
          (row) =>
            row.cells.length >= 2 &&
            /^(?:project\s*)?(?:title|name)\s*:?$/i.test(text(row.cells[0])),
        );
        if (!title) continue;
        const fields = rows
          .filter((row) => row !== title && row.cells.length >= 2)
          .map((row) => ({ label: text(row.cells[0]), cell: row.cells[1] }));
        if (
          !fields.some((field) =>
            /description|abstract|detail/i.test(field.label),
          )
        )
          continue;
        originals.push(candidate);
        sources.push({
          title: title.cells[1],
          fields,
          excerpt: text(
            fields.find((field) =>
              /description|abstract|detail/i.test(field.label),
            ).cell,
          ).slice(0, 220),
        });
      }
    if (!sources.length) return;
    let host = originals[0];
    while (host !== main && originals.some((node) => !host.contains(node)))
      host = host.parentElement;
    const shell = el("section", "cp-project-browser");
    if (host === main) {
      let before = originals[0];
      while (before.parentElement !== main) before = before.parentElement;
      own(shell, main, before);
    } else own(shell, host.parentNode, host);
    shell.setAttribute("aria-label", "Approved projects");
    const toolbar = el("div", "cp-project-toolbar"),
      search = el("input"),
      size = el("select"),
      count = el("span");
    search.type = "search";
    search.placeholder = "Search projects";
    search.setAttribute("aria-label", "Search approved projects");
    for (const n of [9, 18, 36]) {
      const option = el("option", null, n + " per page");
      option.value = n;
      size.append(option);
    }
    size.setAttribute("aria-label", "Projects per page");
    toolbar.append(search, size, count);
    shell.append(toolbar);
    const grid = el("div", "cp-project-grid");
    shell.append(grid);
    const pager = el("nav", "cp-project-pagination");
    pager.setAttribute("aria-label", "Project pages");
    const previous = el("button", null, "Previous"),
      next = el("button", null, "Next"),
      position = el("span");
    previous.type = next.type = "button";
    pager.append(previous, position, next);
    shell.append(pager);
    let page = 0;
    const entries = sources.map((source) => {
      const card = el("article", "cp-project-card"),
        title = el("h3");
      for (const node of [...source.title.childNodes]) move(node, title);
      card.append(title);
      if (source.excerpt)
        card.append(el("p", "cp-project-excerpt", source.excerpt));
      const details = el("details"),
        summary = el("summary", null, "View more");
      details.append(summary);
      source.fields.forEach(({ cell, label }) => {
        const group = el("div", "cp-project-field");
        group.append(el("h4", null, label));
        for (const child of [...cell.childNodes]) move(child, group);
        details.append(group);
      });
      card.append(details);
      grid.append(card);
      return {
        card,
        search: (title.textContent + " " + details.textContent).toLowerCase(),
      };
    });
    // The full original listing returns when the extension is disabled.
    if (host !== main) mark(host, "cp-project-original");
    else
      for (const original of originals) mark(original, "cp-project-original");
    function render() {
      const filtered = entries.filter((entry) =>
        entry.search.includes(search.value.trim().toLowerCase()),
      );
      const limit = Number(size.value),
        pages = Math.max(1, Math.ceil(filtered.length / limit));
      page = Math.max(0, Math.min(page, pages - 1));
      for (const entry of entries) entry.card.hidden = true;
      for (const entry of filtered.slice(page * limit, (page + 1) * limit))
        entry.card.hidden = false;
      count.textContent = filtered.length + " projects";
      position.textContent = `Page ${page + 1} of ${pages}`;
      previous.disabled = page === 0;
      next.disabled = page >= pages - 1;
    }
    search.addEventListener("input", () => {
      page = 0;
      render();
    });
    size.addEventListener("change", () => {
      page = 0;
      render();
    });
    previous.addEventListener("click", () => {
      page--;
      render();
    });
    next.addEventListener("click", () => {
      page++;
      render();
    });
    render();
    const beforePrint = () => {
      for (const entry of entries) {
        entry.open = entry.card.querySelector("details").open;
        entry.card.hidden = false;
        entry.card.querySelector("details").open = true;
      }
    };
    const afterPrint = () => {
      for (const entry of entries)
        entry.card.querySelector("details").open = !!entry.open;
      render();
    };
    addEventListener("beforeprint", beforePrint);
    addEventListener("afterprint", afterPrint);
    undo.push(() => {
      removeEventListener("beforeprint", beforePrint);
      removeEventListener("afterprint", afterPrint);
    });
  }
  function assignments(main) {
    if (!/courseportal\.aspx$/i.test(location.pathname)) return;
    const table =
      main.querySelector("#DataContent_gvPortalSummary") ||
      [...main.querySelectorAll("table")].find(
        (candidate) =>
          /course title/i.test(text(candidate.rows[0] || candidate)) &&
          /deadline/i.test(text(candidate.rows[0] || candidate)),
      );
    if (!table || table.classList.contains("cp-assignments")) return;
    const header = table.rows[0];
    if (!header) return;
    const column = (pattern) =>
      [...header.cells].findIndex((cell) => pattern.test(text(cell)));
    const courseAt = column(/course title/i);
    const titleAt = column(/^title$/i);
    const deadlineAt = column(/deadline/i);
    const submissionAt = column(/submission/i);
    if (courseAt < 0 || deadlineAt < 0) return;

    const parseDeadline = (value) => {
      const time = Date.parse(value.replace(/,/g, " ").replace(/\s+/g, " "));
      return Number.isFinite(time) ? time : null;
    };
    const now = Date.now();
    const entries = [...table.rows].slice(1).filter((row) => row.cells.length > deadlineAt).map((row) => {
      const submission = submissionAt >= 0 ? text(row.cells[submissionAt]) : "";
      const deadline = parseDeadline(text(row.cells[deadlineAt]));
      return {
        row,
        course: text(row.cells[courseAt]) || "Other",
        title: titleAt >= 0 ? text(row.cells[titleAt]) : "",
        deadline,
        state: /not\s*submitted/i.test(submission)
          ? "missed"
          : /submitted/i.test(submission)
            ? "submitted"
            : "pending",
        display: row.style.display,
      };
    });
    if (!entries.length) return;
    mark(table, "cp-assignments");

    const courses = [...new Set(entries.map((entry) => entry.course))];
    const saved = (() => {
      try {
        return JSON.parse(localStorage.getItem("cuiPortalPlusAssignments")) || {};
      } catch {
        return {};
      }
    })();
    const state = {
      course: courses.includes(saved.course) ? saved.course : "all",
      status: ["all", "pending", "submitted", "missed"].includes(saved.status)
        ? saved.status
        : "all",
      query: "",
      collapsed: new Set(),
    };
    const remember = () => {
      try {
        localStorage.setItem(
          "cuiPortalPlusAssignments",
          JSON.stringify({ course: state.course, status: state.status }),
        );
      } catch {}
    };

    const day = 86400000;
    const dueLabel = (entry) => {
      if (!entry.deadline) return null;
      if (entry.state === "missed") return { text: "Missed", tone: "missed" };
      if (entry.state !== "pending") return null;
      const remaining = entry.deadline - now;
      const minutes = Math.round(Math.abs(remaining) / 60000);
      const clock =
        minutes < 60
          ? `${minutes} min`
          : `${Math.floor(minutes / 60)}h ${minutes % 60}m`;
      if (remaining < 0)
        return {
          text: remaining > -day ? `Overdue by ${clock}` : `Overdue ${Math.ceil(-remaining / day)}d`,
          tone: "missed",
        };
      if (remaining < day) return { text: `Due in ${clock}`, tone: "soon" };
      const days = Math.ceil(remaining / day);
      if (days === 1) return { text: "Due tomorrow", tone: "soon" };
      if (days <= 7) return { text: `Due in ${days} days`, tone: "soon" };
      return { text: `Due in ${days} days`, tone: "later" };
    };
    for (const entry of entries) {
      mark(entry.row, `cp-assign-${entry.state}`);
      if (submissionAt >= 0)
        mark(entry.row.cells[submissionAt], `cp-submission-${entry.state}`);
      const badge = dueLabel(entry);
      if (badge) {
        const node = own(el("span", `cp-due-badge cp-due-${badge.tone}`, badge.text), entry.row.cells[deadlineAt]);
        entry.badge = node;
      }
    }

    // Group rows by course; nearest pending deadline first inside a group,
    // then the rest newest-first. Groups order by their nearest deadline.
    const sortKey = (entry) =>
      entry.state === "pending" && entry.deadline
        ? entry.deadline
        : Number.MAX_SAFE_INTEGER - (entry.deadline || 0);
    const groups = courses
      .map((course) => {
        const rows = entries
          .filter((entry) => entry.course === course)
          .sort((a, b) => sortKey(a) - sortKey(b));
        const next = rows.find((entry) => entry.state === "pending" && entry.deadline >= now);
        return { course, rows, next: next?.deadline ?? Infinity };
      })
      .sort((a, b) => a.next - b.next);
    const originalOrder = [...table.rows];
    undo.push(() => {
      const body = header.parentNode;
      for (const row of originalOrder) body.append(row);
      for (const entry of entries) entry.row.style.display = entry.display;
    });
    const groupHeaders = new Map();
    for (const group of groups) {
      const pending = group.rows.filter((entry) => entry.state === "pending").length;
      const head = el("tr", "cp-assign-group");
      const cell = el("td");
      cell.colSpan = header.cells.length;
      const button = el("button", "cp-assign-group-toggle");
      button.type = "button";
      button.setAttribute("aria-expanded", "true");
      const nextText = group.next === Infinity ? "" : ` · next due ${new Date(group.next).toLocaleDateString(undefined, { day: "numeric", month: "short" })}`;
      button.textContent = `${group.course}  ·  ${pending} pending${nextText}`;
      button.addEventListener("click", () => {
        if (state.collapsed.has(group.course)) state.collapsed.delete(group.course);
        else state.collapsed.add(group.course);
        button.setAttribute("aria-expanded", String(!state.collapsed.has(group.course)));
        apply();
      });
      cell.append(button);
      head.append(cell);
      own(head, header.parentNode);
      groupHeaders.set(group.course, head);
      for (const entry of group.rows) header.parentNode.append(entry.row);
    }

    const emptyRow = el("tr", "cp-assign-empty");
    const emptyCell = el("td", null, "No assignments match this filter.");
    emptyCell.colSpan = header.cells.length;
    emptyRow.append(emptyCell);
    own(emptyRow, header.parentNode);

    // Toolbar: next-deadline strip, search, course chips, status chips.
    const toolbar = el("div", "cp-assign-toolbar");
    const pendingEntries = entries
      .filter((entry) => entry.state === "pending" && entry.deadline)
      .sort((a, b) => a.deadline - b.deadline);
    const next = pendingEntries[0];
    const strip = el(
      "p",
      "cp-assign-next",
      next
        ? `Next deadline: ${next.title || "Assignment"} (${next.course}) — ${dueLabel(next)?.text.toLowerCase() || ""} · ${pendingEntries.length} pending`
        : "No pending assignments. All clear.",
    );
    toolbar.append(strip);
    const search = el("input", "cp-assign-search");
    search.type = "search";
    search.placeholder = "Search assignments…";
    search.setAttribute("aria-label", "Search assignments");
    search.addEventListener("input", () => {
      state.query = search.value.trim().toLowerCase();
      apply();
    });
    toolbar.append(search);
    const chipRow = (options, current, pick) => {
      const row = el("div", "cp-assign-chips");
      for (const option of options) {
        const chip = el("button", "cp-assign-chip", option.label);
        chip.type = "button";
        chip.dataset.value = option.value;
        chip.setAttribute("aria-pressed", String(option.value === current()));
        chip.addEventListener("click", () => {
          pick(option.value);
          remember();
          apply();
        });
        row.append(chip);
      }
      toolbar.append(row);
      return row;
    };
    const courseChips = chipRow(
      [
        { value: "all", label: `All courses (${entries.length})` },
        ...groups.map((group) => ({
          value: group.course,
          label: `${group.course} (${group.rows.length})`,
        })),
      ],
      () => state.course,
      (value) => (state.course = value),
    );
    const count = (status) => entries.filter((entry) => entry.state === status).length;
    const statusChips = chipRow(
      [
        { value: "all", label: "All" },
        { value: "pending", label: `Pending (${count("pending")})` },
        { value: "submitted", label: `Submitted (${count("submitted")})` },
        { value: "missed", label: `Not submitted (${count("missed")})` },
      ],
      () => state.status,
      (value) => (state.status = value),
    );
    const anchor = table.parentElement?.classList.contains("cp-table-scroll")
      ? table.parentElement
      : table;
    own(toolbar, anchor.parentNode, anchor);

    function apply() {
      for (const chip of courseChips.children)
        chip.setAttribute("aria-pressed", String(chip.dataset.value === state.course));
      for (const chip of statusChips.children)
        chip.setAttribute("aria-pressed", String(chip.dataset.value === state.status));
      let visible = 0;
      for (const group of groups) {
        let groupVisible = 0;
        for (const entry of group.rows) {
          const show =
            (state.course === "all" || entry.course === state.course) &&
            (state.status === "all" || entry.state === state.status) &&
            (!state.query ||
              `${entry.course} ${entry.title}`.toLowerCase().includes(state.query));
          entry.row.style.display =
            show && !state.collapsed.has(group.course) ? entry.display : "none";
          if (show) groupVisible++;
        }
        groupHeaders.get(group.course).style.display = groupVisible ? "" : "none";
        visible += groupVisible;
      }
      emptyRow.style.display = visible ? "none" : "";
    }
    apply();
  }

  function marksForecast(main) {
    if (!main.querySelector("#DataContent_gvQuiz_lblProjectedMarks") ||
        main.querySelector(".cp-marks-forecast")) return;

    // Portal "projected marks" are weighted contributions. Theory is
    // Quiz 15 + Assignment 10 + Mid 25 + Final 50; lab is Lab
    // assignments 25 + Lab mid 25 + Final lab 50. Theory/lab then combine
    // by credit hours (3+1 => 75/25, 2+1 => 2/3 + 1/3).
    const comp = {
      quiz: null, assignment: null, mid: null, theoryFinal: null,
      labAssignment: null, labMid: null, labFinal: null, labOther: null,
    };
    const add = (key, v) => { comp[key] = (comp[key] || 0) + v; };
    for (const el of main.querySelectorAll('[id$="_lblProjectedMarks"]')) {
      const v = parseFloat(el.textContent);
      if (!Number.isFinite(v)) continue;
      const id = el.id;
      if (/gv(FinalLab|LabFinal)/i.test(id)) add("labFinal", v);
      else if (/gvLab.*(Assign|Task)/i.test(id) || /gv(Assign|Task).*Lab/i.test(id)) add("labAssignment", v);
      else if (/gvLab.*(Mid|Sessional)/i.test(id) || /gv(Mid|Sessional).*Lab/i.test(id)) add("labMid", v);
      else if (/gvLab/i.test(id)) add("labOther", v);
      else if (/gvQuiz/i.test(id)) add("quiz", v);
      else if (/gv(Assign|Task)/i.test(id)) add("assignment", v);
      else if (/gv(Mid|Sessional)/i.test(id)) add("mid", v);
      else if (/gvFinals?(_|$)/i.test(id)) add("theoryFinal", v);
    }
    const hasLab = ["labAssignment", "labMid", "labFinal", "labOther"]
      .some((k) => comp[k] !== null);
    const hasTheory = ["quiz", "assignment", "mid", "theoryFinal"]
      .some((k) => comp[k] !== null);
    if (!hasTheory && !hasLab) return;

    const GRADES = [
      ["A", 85, 4.0], ["A-", 80, 3.66], ["B+", 75, 3.33], ["B", 71, 3.0],
      ["B-", 68, 2.66], ["C+", 64, 2.33], ["C", 61, 2.0], ["C-", 58, 1.66],
      ["D+", 54, 1.3], ["D", 50, 1.0], ["F", 0, 0],
    ];
    const gradeFor = (pct) =>
      GRADES.find(([, min]) => Math.round(pct) >= min) || GRADES[GRADES.length - 1];
    const rawNeededFor = (min) => Math.max(0, min - 0.5); // .5 rounds up
    const fmt = (n) => (Math.round(n * 10) / 10).toString();

    const creditText = main.querySelector("#DataContent_lbCreditHours")?.textContent || "";
    const creditMatch = creditText.match(/(\d+)\s*\+\s*(\d+)/);
    const theoryCredits = creditMatch ? +creditMatch[1] : 3;
    const labCredits = creditMatch ? +creditMatch[2] : (hasLab ? 1 : 0);

    const options = (selected) => Array.from({ length: 51 }, (_, i) =>
      `<option value="${i}"${i === selected ? " selected" : ""}>${i} / 50</option>`).join("");
    // Prefill expected finals from the secured rate of completed parts.
    const rate = (done, weight) => weight > 0 ? Math.min(1, done / weight) : 0.6;
    const theoryDoneW = (comp.quiz !== null ? 15 : 0) +
      (comp.assignment !== null ? 10 : 0) + (comp.mid !== null ? 25 : 0);
    const theoryDone = (comp.quiz || 0) + (comp.assignment || 0) + (comp.mid || 0);
    const labDoneW = (comp.labAssignment !== null ? 25 : 0) +
      (comp.labMid !== null ? 25 : 0) + (comp.labOther !== null ? 50 : 0);
    const labDone = (comp.labAssignment || 0) + (comp.labMid || 0) + (comp.labOther || 0);
    const expTheory = Math.round(rate(theoryDone, theoryDoneW) * 50);
    const expLab = Math.round(rate(labDone, labDoneW) * 50);

    const panel = document.createElement("section");
    panel.className = "cp-marks-forecast";
    panel.innerHTML = `
      <div class="cp-mf-head"><h3>Grade forecast</h3><span>D = 50 · pass</span></div>
      <div class="cp-mf-body"></div>`;
    const body = panel.querySelector(".cp-mf-body");

    const chip = (label, value, weight) => value === null
      ? `<span class="cp-mf-chip cp-mf-pending">${label} · pending</span>`
      : `<span class="cp-mf-chip">${label} <b>${fmt(value)}/${weight}</b></span>`;

    const render = () => {
      const tc = hasTheory ? theoryCredits : 0;
      const lc = hasLab ? labCredits : 0;
      const totalCredits = tc + lc || 1;
      const tShare = tc / totalCredits, lShare = lc / totalCredits;

      // Secured overall percentage from uploaded components only.
      const secured = tShare * (theoryDone + (comp.theoryFinal || 0)) +
        lShare * (labDone + (comp.labFinal || 0));
      // Non-final parts not uploaded yet (rare now): assume the same rate
      // as completed parts in the forecast, and say so in one short line.
      const theoryPendingW = 50 - theoryDoneW;
      const labPendingW = hasLab ? 50 - labDoneW : 0;
      const pendingAssumed = tShare * theoryPendingW * rate(theoryDone, theoryDoneW) +
        lShare * labPendingW * rate(labDone, labDoneW);

      const theoryInput = panel.querySelector("[data-cp-exp-theory]");
      const labInput = panel.querySelector("[data-cp-exp-lab]");
      const expT = comp.theoryFinal !== null ? comp.theoryFinal
        : theoryInput ? +theoryInput.value : expTheory;
      const expL = comp.labFinal !== null ? comp.labFinal
        : labInput ? +labInput.value : expLab;
      const forecast = secured + pendingAssumed +
        (comp.theoryFinal === null ? tShare * expT : 0) +
        (hasLab && comp.labFinal === null ? lShare * expL : 0);
      const [g, , gp] = gradeFor(forecast);

      // Needed-marks solver for a target grade, split by final component.
      // Each final mark /50 adds share*1 overall points.
      const needFor = (min) => {
        const gap = rawNeededFor(min) - secured - pendingAssumed;
        const tRemain = comp.theoryFinal === null && hasTheory;
        const lRemain = hasLab && comp.labFinal === null;
        if (gap <= 0) return { cls: "cp-ok", text: "Already secured" };
        const maxGain = (tRemain ? tShare * 50 : 0) + (lRemain ? lShare * 50 : 0);
        if (gap > maxGain) return { cls: "cp-no", text: "Not possible" };
        if (tRemain && lRemain) {
          const theoryIfLab = Math.ceil((gap - lShare * expL) / tShare);
          const labIfTheory = Math.ceil((gap - tShare * expT) / lShare);
          const parts = [];
          parts.push(theoryIfLab <= 0
            ? `with lab ${expL}/50, theory final not needed`
            : `lab ${expL}/50 → theory final ${theoryIfLab}/50`);
          parts.push(labIfTheory <= 0
            ? `with theory ${expT}/50, lab final not needed`
            : `theory ${expT}/50 → lab final ${labIfTheory}/50`);
          return { cls: "", text: parts.join(" · ") };
        }
        if (tRemain) return { cls: "", text: `Theory final ${Math.ceil(gap / tShare)}/50` };
        if (lRemain) return { cls: "", text: `Lab final ${Math.ceil(gap / lShare)}/50` };
        return { cls: "cp-no", text: "Not possible" };
      };
      const pass = needFor(50);
      const targetSel = panel.querySelector("[data-cp-target]");
      const targetName = targetSel ? targetSel.value : "B";
      const target = GRADES.find(([name]) => name === targetName) || GRADES[3];
      const targetNeed = needFor(target[1]);

      const finalCard = (kind, label, uploaded, expected) => uploaded !== null
        ? `<div class="cp-mf-card"><span>${label}</span><b>${fmt(uploaded)} / 50</b><small>uploaded</small></div>`
        : `<div class="cp-mf-card"><span>${label}</span>
             <select data-cp-exp-${kind} aria-label="Expected ${label} marks">${options(expected)}</select>
             <small>expected</small></div>`;

      body.innerHTML = `
        <div class="cp-mf-secured"><b>${fmt(secured)}%</b><span>secured so far</span></div>
        <div class="cp-mf-chips">
          ${hasTheory ? chip("Quiz", comp.quiz, 15) + chip("Assignment", comp.assignment, 10) + chip("Mid", comp.mid, 25) : ""}
          ${hasLab ? chip("Lab assign.", comp.labAssignment, 25) + chip("Lab mid", comp.labMid, 25) +
            (comp.labOther !== null ? chip("Lab internal", comp.labOther, 50) : "") : ""}
        </div>
        <div class="cp-mf-finals">
          ${hasTheory ? finalCard("theory", "Final theory", comp.theoryFinal, expT) : ""}
          ${hasLab ? finalCard("lab", "Final lab", comp.labFinal, expL) : ""}
        </div>
        <p class="cp-mf-forecast">Expected total <b>${fmt(forecast)}% · ${g} (${gp.toFixed(2)})</b></p>
        <p class="cp-mf-pass ${pass.cls}">Pass (D): ${pass.text}</p>
        <div class="cp-mf-target">
          <label>Target grade
            <select data-cp-target>${GRADES.slice(0, -1).map(([name]) =>
              `<option${name === targetName ? " selected" : ""}>${name}</option>`).join("")}</select>
          </label>
          <span class="${targetNeed.cls}">${targetNeed.text}</span>
        </div>
        ${(theoryPendingW > 0 || labPendingW > 0) && (comp.theoryFinal === null || comp.labFinal === null)
          ? `<p class="cp-mf-note">Pending internal parts estimated at your current rate.</p>` : ""}`;
    };
    panel.addEventListener("change", render);
    render();
    const anchor = main.querySelector("#DataContent_gvQuiz")?.closest("div");
    (anchor?.parentElement || main).prepend(panel);
    undo.push(() => panel.remove());
  }

  function attendancePlanner(main) {
    if (main.querySelector(".cp-attendance-planner")) return;
    const onAttendancePage = /attendance/i.test(location.pathname);
    const number = (value) => {
      const match = String(value || "").replace(/,/g, "").match(/-?\d+(?:\.\d+)?/);
      const parsed = match ? parseFloat(match[0]) : NaN;
      return Number.isFinite(parsed) ? parsed : null;
    };
    let table = null, header = null, labels = [];
    for (const candidate of main.querySelectorAll("table")) {
      if (candidate.closest(".cp-original-ecard,.cp-profile-card,.cp-customizer-host")) continue;
      if (candidate.parentElement?.closest("table")) continue;
      const row = [...candidate.rows].find((entry) => {
        const cells = [...entry.cells].map(text);
        const joined = cells.join(" ");
        const looksAttendance =
          /attendance|present|absent|total\s*classes/i.test(joined);
        const looksCourseSummary =
          onAttendancePage &&
          /course|subject/i.test(joined) &&
          /present|absent|total|percent|%/i.test(joined);
        return entry.cells.length >= 2 && (looksAttendance || looksCourseSummary);
      });
      if (!row) continue;
      table = candidate;
      header = row;
      labels = [...row.cells].map(text);
      break;
    }
    if (!table || !header) return;
    const column = (pattern) => labels.findIndex((label) => pattern.test(label));
    const courseAt = column(/course|subject|title/i);
    const presentAt = column(/present|attended/i);
    const absentAt = column(/absent|missed/i);
    const totalAt = column(/total\s*(classes|lectures)?|conducted|held/i);
    const percentAt = column(/percent|%|attendance\s*(%|percentage)?$/i);
    const TARGET = 75;
    const entries = [];
    for (const row of [...table.rows]) {
      if (row === header || row.cells.length < 2) continue;
      const cellText = (index) =>
        index >= 0 && row.cells[index] ? text(row.cells[index]) : "";
      let course = cellText(courseAt);
      if (!course || number(course) !== null) {
        const named = [...row.cells].map(text).find(
          (value) => value && number(value) === null && !/%/.test(value),
        );
        course = named || course;
      }
      if (!course || /^total\b/i.test(course)) continue;
      let present = number(cellText(presentAt));
      let absent = number(cellText(absentAt));
      let total = number(cellText(totalAt));
      let percent = number(cellText(percentAt));
      if (percent !== null && percent > 100) percent = null;
      if (total === null && present !== null && absent !== null)
        total = present + absent;
      if (present === null && total !== null && absent !== null)
        present = total - absent;
      if (absent === null && total !== null && present !== null)
        absent = total - present;
      const hasCounts =
        present !== null && total !== null && total > 0 && present >= 0 && present <= total;
      if (hasCounts) percent = (present / total) * 100;
      if (percent === null || percent < 0 || percent > 100) continue;
      let advice;
      if (!hasCounts) {
        advice =
          percent >= TARGET
            ? "At or above target (class counts not shown)"
            : "Below target (class counts not shown)";
      } else if (percent >= TARGET) {
        const canMiss = Math.max(0, Math.floor(present / (TARGET / 100) - total));
        advice =
          canMiss > 0
            ? `Can miss ${canMiss} more class${canMiss === 1 ? "" : "es"} and stay at or above ${TARGET}%`
            : `At target — attend the next class to stay at or above ${TARGET}%`;
      } else {
        const needed = Math.max(
          1,
          Math.ceil((TARGET / 100 * total - present) / (1 - TARGET / 100)),
        );
        advice = `Attend next ${needed} class${needed === 1 ? "" : "es"} in a row to reach ${TARGET}%`;
      }
      entries.push({ course, percent, present, total, hasCounts, advice });
    }
    if (!entries.length) return;
    mark(table, "cp-attendance-source");
    const panel = el("section", "cp-attendance-planner");
    panel.setAttribute("aria-label", "Attendance planner");
    panel.append(el("h3", null, "Attendance planner"));
    panel.append(
      el(
        "p",
        "cp-ap-note",
        `Target ${TARGET}%. Calculated locally from the table below; nothing is saved or submitted.`,
      ),
    );
    const summary = el("table", "cp-ap-table");
    const head = el("tr");
    for (const label of ["Course", "Attendance", "Classes", "Plan"])
      head.append(el("th", null, label));
    summary.append(head);
    for (const entry of entries) {
      const row = el("tr");
      const status = el(
        "span",
        `cp-ap-badge ${entry.percent >= TARGET ? "cp-ap-ok" : "cp-ap-low"}`,
        entry.percent >= TARGET ? "On track" : "Below 75%",
      );
      const attendance = el("td");
      attendance.append(
        el("strong", null, `${entry.percent.toFixed(1)}%`),
        document.createTextNode(" "),
        status,
      );
      row.append(
        el("td", "cp-ap-course", entry.course),
        attendance,
        el(
          "td",
          null,
          entry.hasCounts ? `${entry.present} / ${entry.total} present` : "—",
        ),
        el("td", entry.percent >= TARGET ? "cp-ok" : "cp-no", entry.advice),
      );
      summary.append(row);
    }
    panel.append(summary);
    const anchor = table.parentElement?.classList.contains("cp-table-scroll")
      ? table.parentElement
      : table;
    own(panel, anchor.parentNode, anchor);
  }

  // New marks & uploads tracker (contributed by Qasim Shabir).
  // Compares the marks / course files visible on this page with a local
  // snapshot from the last visit and highlights what is new or changed.
  // Only hashes are stored: item identities and mark/file fingerprints are
  // SHA-256 hashed, scoped per student by the hashed enrollment from
  // identity.js. Actual mark values and file names are never saved, and
  // nothing is sent anywhere. Pending highlights stay until the student
  // clicks "Mark all seen".
  async function updatesTracker(main) {
    if (main.querySelector(".cp-updates-tracker")) return;
    const path = location.pathname.toLowerCase();
    // Result Card / transcript pages keep only the CGPA predictor; the
    // marks & uploads tracker belongs on marks summary / contents pages.
    if (/resultcard|result-card|transcript/.test(path) ||
        /\bresult card\b/i.test(text(main.querySelector("h1, h2, .page-title, .cp-page-title"))))
      return;
    const onContentsPage =
      /courseportalcontentssummary\.aspx$/.test(path) ||
      /content|download|material/.test(path);
    const onMarksPage =
      /qamarks|quizassignmentmarks|assignmentmarks|marks|grade/.test(
        path,
      ) || Boolean(main.querySelector('[id$="_lblProjectedMarks"]'));
    if (!onContentsPage && !onMarksPage) {
      // Still allow a strong generic signal from table headers below.
      const strong = [...main.querySelectorAll("table")].some((table) => {
        const head = text(table.rows[0] || table);
        return (
          (/obtained/i.test(head) && /total|max/i.test(head)) ||
          (/download\s*files?/i.test(head) && /upload\s*date/i.test(head))
        );
      });
      if (!strong) return;
    }
    const key = location.href;
    if (trackerKey === key) return;

    const normalize = (value) =>
      String(value || "")
        .replace(/\s+/g, " ")
        .trim()
        .toLowerCase();
    const hash = async (value) => {
      const input = `cui-portal-plus-updates-v1:${value}`;
      try {
        const digest = await crypto.subtle.digest(
          "SHA-256",
          encoder.encode(input),
        );
        return [...new Uint8Array(digest)]
          .map((byte) => byte.toString(16).padStart(2, "0"))
          .join("")
          .slice(0, 32);
      } catch {
        let h1 = 0xdeadbeef;
        let h2 = 0x41c6ce57;
        for (let i = 0; i < input.length; i++) {
          const code = input.charCodeAt(i);
          h1 = Math.imul(h1 ^ code, 2654435761);
          h2 = Math.imul(h2 ^ code, 1597334677);
        }
        h1 =
          Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^
          Math.imul(h2 ^ (h2 >>> 13), 3266489909);
        h2 =
          Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^
          Math.imul(h1 ^ (h1 >>> 13), 3266489909);
        return (
          (h2 >>> 0).toString(16).padStart(8, "0") +
          (h1 >>> 0).toString(16).padStart(8, "0")
        );
      }
    };
    const skipped = (node) =>
      !node ||
      node.closest(
        ".cp-original-ecard,.cp-profile-card,.cp-customizer-host," +
          ".cp-marks-forecast,.cp-updates-tracker,.cp-bulk-toolbar",
      );
    const courseSelect = main.querySelector(
      "#DataContent_ddlCourses, select[name*='ddlCourses' i], " +
        "select[id*='course' i], select[name*='course' i]",
    );
    const courseContext = normalize(
      text(courseSelect?.selectedOptions?.[0]),
    ).replace(/^-+\s*select course\s*-+$/, "");
    const items = [];
    let anchor = null;

    // --- Marks / result rows ---
    if (onMarksPage || !onContentsPage) {
      const qualifies = (table) =>
        [...table.rows].some((row) => {
          const joined = [...row.cells].map(text).join(" ");
          return (
            row.cells.length >= 2 &&
            /obtained|marks|score|grade|gpa/i.test(joined) &&
            /assessment|course|quiz|assignment|midterm|final|total|title|name/i.test(
              joined,
            )
          );
        });
      const tables = [...main.querySelectorAll("table")].filter(
        (table) =>
          !skipped(table) &&
          !table.parentElement?.closest("table") &&
          ![...table.querySelectorAll("table")].some(qualifies),
      );
      for (const [tableIndex, table] of tables.entries()) {
        const header = [...table.rows].find((row) => {
          const labels = [...row.cells].map(text);
          const joined = labels.join(" ");
          return (
            row.cells.length >= 2 &&
            /obtained|marks|score|grade|gpa/i.test(joined) &&
            /assessment|course|quiz|assignment|midterm|final|total|title|name/i.test(
              joined,
            ) &&
            !/present|absent|deadline|submission/i.test(joined)
          );
        });
        if (!header) continue;
        const labels = [...header.cells].map(text);
        const column = (pattern) =>
          labels.findIndex((label) => pattern.test(label));
        const valueAt = labels
          .map((label, index) => ({ label, index }))
          .filter(
            ({ label }) =>
              /obtained|score|grade|gpa/i.test(label) ||
              (/marks/i.test(label) &&
                !/total|max|weightage|projected/i.test(label)),
          )
          .map(({ index }) => index);
        if (!valueAt.length) continue;
        const totalAt = column(/total|max|out\s*of|weightage/i);
        const courseAt = column(/course|subject/i);
        const labelAt = column(
          /assessment|activity|quiz|assignment|title|name|description/i,
        );
        const nameAt = labelAt >= 0 ? labelAt : courseAt;
        if (nameAt < 0) continue;
        const tableContext = normalize(
          table.id || text(table.caption) || `table-${tableIndex}`,
        );
        const seenLabels = new Map();
        for (const row of [...table.rows]) {
          if (row === header || row.cells.length < 2 || skipped(row))
            continue;
          if (
            row.cells.length === 1 ||
            (row.cells[0] && row.cells[0].colSpan > 1 && !row.cells[1])
          )
            continue;
          const cellText = (index) =>
            index >= 0 && row.cells[index] ? text(row.cells[index]) : "";
          const label = cellText(nameAt);
          if (!label || /^(total|grand total|projected|summary)\b/i.test(label))
            continue;
          const values = valueAt.map(cellText);
          const total = cellText(totalAt);
          if (!values.some(Boolean) && !/\d/.test(total)) continue;
          const course = courseAt >= 0 && courseAt !== nameAt
            ? cellText(courseAt)
            : "";
          const display = (course ? `${course} — ${label}` : label).slice(
            0,
            90,
          );
          const identityBase = normalize(
            `${tableContext}|${course}|${label}|${total}`,
          );
          const occurrence = (seenLabels.get(identityBase) || 0) + 1;
          seenLabels.set(identityBase, occurrence);
          items.push({
            kind: "mark",
            name: display,
            identity: `${identityBase}|${occurrence}`,
            fingerprint: normalize(values.join("|") || "pending"),
            row,
            badgeCell: row.cells[valueAt[0]] || row.cells[nameAt],
          });
          anchor = anchor || table;
        }
      }
    }

    // --- Course contents / uploaded files ---
    if (onContentsPage || !onMarksPage) {
      const filePattern =
        /\.(pdf|docx?|pptx?|xlsx?|zip|rar|7z|txt|csv|jpe?g|png|gif|mp4|mp3)(\?|#|$)/i;
      const links = [...main.querySelectorAll("a[href]")].filter((link) => {
        if (skipped(link) || link.closest("nav,header,footer")) return false;
        const href = link.getAttribute("href") || "";
        if (/^(javascript:|mailto:|#)/i.test(href)) return false;
        if (/submit|upload\s*assignment/i.test(`${href} ${text(link)}`))
          return false;
        return (
          /downloadfile\.aspx/i.test(href) ||
          filePattern.test(href) ||
          link.hasAttribute("download")
        );
      });
      const seenIdentities = new Set();
      for (const link of links) {
        const row = link.closest("tr");
        const table = link.closest("table");
        let title = "";
        let uploadDate = "";
        if (table && row) {
          const header = [...table.rows].find((entry) =>
            [...entry.cells].some((cell) => /title|file|upload/i.test(text(cell))),
          );
          if (header) {
            const labels = [...header.cells].map(text);
            const titleAt = labels.findIndex((label) => /title/i.test(label));
            const dateAt = labels.findIndex((label) =>
              /upload\s*date|date/i.test(label),
            );
            if (titleAt >= 0 && row.cells[titleAt])
              title = text(row.cells[titleAt]);
            if (dateAt >= 0 && row.cells[dateAt])
              uploadDate = text(row.cells[dateAt]);
          }
          if (!title) {
            title =
              [...row.cells]
                .map(text)
                .filter(
                  (value) =>
                    value &&
                    !/^\d{1,2}[-/ ]\w{3,9}[-/ ]\d{2,4}/.test(value) &&
                    !/^download$/i.test(value),
                )
                .sort((a, b) => b.length - a.length)[0] || "";
          }
        }
        if (!title || /^download$/i.test(title))
          title = text(link) || link.getAttribute("title") || "";
        let linkId = "";
        try {
          const url = new URL(link.href, location.href);
          // Keep only stable-looking identifiers; volatile session/token
          // parameters would otherwise look like a changed file each visit.
          const params = [...url.searchParams.entries()]
            .filter(([name]) => /id|file|name|path|code/i.test(name))
            .sort(([a], [b]) => a.localeCompare(b))
            .map(([name, value]) => `${name}=${value}`)
            .join("&");
          linkId = `${url.pathname}?${params}`;
        } catch {
          linkId = link.getAttribute("href") || "";
        }
        if (!title || /^download$/i.test(title)) {
          title = linkId.split("/").pop() || "File";
          try {
            title = decodeURIComponent(title);
          } catch {}
        }
        const genericTitle = /^(download|file|view|open)$/i.test(title.trim());
        const identity = normalize(
          genericTitle
            ? `${courseContext}|${linkId}`
            : `${courseContext}|${title}|${uploadDate}`,
        );
        if (seenIdentities.has(identity)) continue;
        seenIdentities.add(identity);
        items.push({
          kind: "upload",
          name: title.replace(/\s+/g, " ").trim().slice(0, 90),
          identity,
          fingerprint: normalize(linkId),
          row: row || link,
          badgeCell: link.closest("td,th") || link.parentElement || link,
        });
        anchor = anchor || table || row || link;
      }
    }

    if (!items.length || !anchor) return;
    items.splice(500);
    trackerKey = key;
    const runId = ++trackerRun;

    for (const item of items) {
      item.id = await hash(`${item.kind}|${item.identity}`);
      item.fingerprintHash = await hash(
        `${item.kind}|${item.identity}|${item.fingerprint}`,
      );
    }
    let owner = "shared";
    try {
      owner =
        (await globalThis.PortalIdentity?.ownerHash(document)) || "shared";
    } catch {}
    const contextHash = await hash(
      `${onContentsPage ? "uploads" : "marks"}|${path}|${courseContext}`,
    );
    const storageKey = `cuiPortalPlusUpdates:v1:${owner}:${contextHash}`;
    const extensionStorage = Boolean(globalThis.chrome?.storage?.local);
    const storeGet = async () => {
      if (extensionStorage)
        return (await chrome.storage.local.get(storageKey))[storageKey];
      try {
        return JSON.parse(localStorage.getItem(storageKey));
      } catch {
        return null;
      }
    };
    const storeSet = async (value) => {
      if (extensionStorage)
        await chrome.storage.local.set({ [storageKey]: value });
      else localStorage.setItem(storageKey, JSON.stringify(value));
    };
    const storeRemove = async () => {
      if (extensionStorage) await chrome.storage.local.remove(storageKey);
      else localStorage.removeItem(storageKey);
    };
    const snapshot = () => ({
      v: 1,
      updatedAt: new Date().toISOString(),
      seen: Object.fromEntries(
        items.slice(0, 500).map((item) => [item.id, item.fingerprintHash]),
      ),
    });

    let stored = null;
    let storageFailed = false;
    try {
      stored = await storeGet();
    } catch {
      storageFailed = true;
    }
    if (
      runId !== trackerRun ||
      !main.isConnected ||
      main.querySelector(".cp-updates-tracker")
    )
      return;
    const firstVisit =
      !stored || !stored.seen || typeof stored.seen !== "object";
    if (firstVisit && !storageFailed) {
      try {
        await storeSet(snapshot());
      } catch {
        storageFailed = true;
      }
    }
    const seen = firstVisit ? {} : stored.seen;
    const changes = firstVisit
      ? []
      : items
          .map((item) => ({
            item,
            state:
              !(item.id in seen)
                ? "new"
                : seen[item.id] !== item.fingerprintHash
                  ? "changed"
                  : null,
          }))
          .filter((entry) => entry.state);

    const panel = el("section", "cp-updates-tracker");
    panel.setAttribute("aria-label", "New marks and uploads tracker");
    panel.append(el("h3", null, "New marks & uploads"));
    const status = el("p", "cp-ut-status");
    status.setAttribute("role", "status");
    status.setAttribute("aria-live", "polite");
    const list = el("ul", "cp-ut-list");
    const actions = el("div", "cp-ut-actions");
    const seenButton = el("button", "cp-ut-seen", "Mark all seen");
    seenButton.type = "button";
    const resetButton = el("button", "cp-ut-reset", "Reset tracker");
    resetButton.type = "button";
    actions.append(seenButton, resetButton);
    panel.append(status, list, actions);

    const describe = () => {
      const count = (kind, state) =>
        changes.filter(
          (entry) => entry.item.kind === kind && entry.state === state,
        ).length;
      const parts = [];
      const add = (n, label) => {
        if (n) parts.push(`${n} ${label}${n === 1 ? "" : "s"}`);
      };
      add(count("upload", "new"), "new upload");
      add(count("mark", "new"), "new mark");
      add(count("mark", "changed"), "changed mark");
      add(count("upload", "changed"), "changed upload");
      return parts.join(" · ");
    };
    const renderStatus = (message) => {
      status.textContent = message;
      list.replaceChildren();
      for (const entry of changes.slice(0, 8)) {
        const row = el("li");
        row.append(
          el(
            "span",
            `cp-ut-badge cp-ut-${entry.state}`,
            entry.state === "new" ? "NEW" : "CHANGED",
          ),
          document.createTextNode(` ${entry.item.name}`),
        );
        list.append(row);
      }
      if (changes.length > 8)
        list.append(el("li", null, `+${changes.length - 8} more below`));
      seenButton.disabled = !changes.length;
    };
    if (storageFailed)
      renderStatus(
        "Tracker could not read local storage, so changes cannot be compared on this visit.",
      );
    else if (firstVisit)
      renderStatus(
        "Tracking started. Current marks and files are saved as the baseline; anything new or changed will be highlighted here on your next visit.",
      );
    else if (changes.length)
      renderStatus(
        `${describe()} since your last visit. Highlights stay until you mark them seen.`,
      );
    else
      renderStatus(
        "No new marks or uploads since your last visit. Tracking is on for this page.",
      );

    const badges = [];
    for (const entry of changes) {
      mark(entry.item.row, `cp-ut-row-${entry.state}`);
      const badge = el(
        "span",
        `cp-ut-badge cp-ut-${entry.state}`,
        entry.state === "new" ? "NEW" : "CHANGED",
      );
      badges.push(own(badge, entry.item.badgeCell));
    }
    const clearHighlights = () => {
      changes.length = 0;
      for (const badge of badges) badge.remove();
      badges.length = 0;
      for (const row of main.querySelectorAll(
        ".cp-ut-row-new,.cp-ut-row-changed",
      ))
        row.classList.remove("cp-ut-row-new", "cp-ut-row-changed");
    };
    const onSeen = async () => {
      seenButton.disabled = true;
      try {
        await storeSet(snapshot());
        clearHighlights();
        renderStatus("All caught up. Current marks and files are now the baseline.");
      } catch {
        seenButton.disabled = false;
        status.textContent =
          "Could not save locally, so highlights were kept. Try again.";
      }
    };
    const onReset = async () => {
      resetButton.disabled = true;
      try {
        await storeRemove();
        await storeSet(snapshot());
        clearHighlights();
        renderStatus("Tracker reset. Current marks and files are the new baseline.");
      } catch {
        status.textContent = "Could not reset the tracker locally. Try again.";
      } finally {
        resetButton.disabled = false;
      }
    };
    seenButton.addEventListener("click", onSeen);
    resetButton.addEventListener("click", onReset);
    undo.push(() => {
      seenButton.removeEventListener("click", onSeen);
      resetButton.removeEventListener("click", onReset);
    });
    const anchorBox = anchor.parentElement?.classList.contains(
      "cp-table-scroll",
    )
      ? anchor.parentElement
      : anchor;
    if (anchorBox.parentNode) own(panel, anchorBox.parentNode, anchorBox);
    else own(panel, main, main.firstChild);
  }

  function cgpaPredictor(main) {
    if (main.querySelector(".cp-cgpa-predictor")) return;
    const path = location.pathname.toLowerCase();
    const tables = [...main.querySelectorAll("table")].filter(
      (table) => !table.closest(".cp-ecard, .cp-profile, .cp-customizer, .cp-marks-forecast"),
    );
    const headerCells = (table) =>
      [...table.querySelectorAll("thead th, tr:first-child th, tr:first-child td")].map((cell) =>
        text(cell).toLowerCase(),
      );
    const findCol = (headers, patterns) =>
      headers.findIndex((header) => patterns.some((pattern) => pattern.test(header)));
    const creditValue = (value) => {
      const raw = String(value || "");
      const split = raw.match(/(\d+(?:\.\d+)?)\s*\+\s*(\d+(?:\.\d+)?)/);
      if (split) return parseFloat(split[1]) + parseFloat(split[2]);
      const parsed = parseFloat(raw);
      return Number.isFinite(parsed) ? parsed : null;
    };

    // Completed semesters: weighted CGPA from semester GPA rows when shown.
    let points = 0, completedCredits = 0, semesters = 0, anchorTable = null;
    for (const table of tables) {
      const headers = headerCells(table);
      const gpaCol = findCol(headers, [/^gpa$/, /semester gpa/, /\bgpa\b/]);
      const creditCol = findCol(headers, [/credit/, /^ch$/, /cr\.? ?hrs?/]);
      const semCol = findCol(headers, [/semester/, /^sem$/]);
      if (gpaCol < 0 || headers[gpaCol].includes("cgpa")) continue;
      if (!anchorTable && (semCol >= 0 || /result|transcript|grade|cgpa|semester/.test(path)))
        anchorTable = table;
      if (creditCol < 0) continue;
      for (const row of table.querySelectorAll("tbody tr, tr")) {
        const cells = [...row.querySelectorAll("td")];
        if (cells.length <= Math.max(gpaCol, creditCol)) continue;
        const label = semCol >= 0 && cells[semCol] ? text(cells[semCol]) : "";
        if (/current|in progress|ongoing/i.test(label)) continue;
        const gpa = parseFloat(text(cells[gpaCol]));
        const credits = creditValue(text(cells[creditCol]));
        if (!(gpa >= 0 && gpa <= 4) || !(credits > 0 && credits <= 40)) continue;
        points += gpa * credits;
        completedCredits += credits;
        semesters++;
      }
    }

    // Current-semester subjects from the result card table, when present.
    const GRADE_POINTS = [
      ["A", 4.0], ["A-", 3.66], ["B+", 3.33], ["B", 3.0], ["B-", 2.66],
      ["C+", 2.33], ["C", 2.0], ["C-", 1.66], ["D+", 1.3], ["D", 1.0], ["F", 0],
    ];
    let subjects = [];
    for (const table of tables) {
      const headers = headerCells(table);
      const nameCol = findCol(headers, [/course.*(title|name)/, /subject/, /^course$/, /title/]);
      const creditCol = findCol(headers, [/credit/, /^ch$/, /cr\.? ?hrs?/]);
      const gradeCol = findCol(headers, [/grade point/, /^gp$/, /^grade$/]);
      if (nameCol < 0 || creditCol < 0) continue;
      const rows = [];
      for (const row of table.querySelectorAll("tbody tr, tr")) {
        const cells = [...row.querySelectorAll("td")];
        if (cells.length <= Math.max(nameCol, creditCol)) continue;
        const name = text(cells[nameCol]).replace(/\s+/g, " ").trim();
        const credits = creditValue(text(cells[creditCol]));
        if (!name || /^(total|course|subject)\b/i.test(name)) continue;
        if (!(credits > 0 && credits <= 6)) continue;
        let grade = "";
        if (gradeCol >= 0 && cells[gradeCol]) {
          const shown = text(cells[gradeCol]).trim().toUpperCase();
          const byLetter = GRADE_POINTS.find(([letter]) => letter === shown);
          const byPoint = GRADE_POINTS.find(([, gp]) => Math.abs(gp - parseFloat(shown)) < 0.005);
          grade = (byLetter || byPoint)?.[0] || "";
        }
        rows.push({ name, credits, grade });
      }
      // Prefer the table with the most plausible subject rows.
      if (rows.length > subjects.length) {
        subjects = rows;
        if (!anchorTable) anchorTable = table;
      }
    }

    const cgpaMatch = text(main).match(/\bCGPA\s*[:\-]?\s*([0-4](?:\.\d{1,2})?)\b/i);
    const relevant =
      anchorTable || subjects.length ||
      /result|transcript|grade|cgpa/.test(path) ||
      (cgpaMatch && /semester|gpa/.test(text(main).toLowerCase()));
    if (!relevant) return;
    const parsedCgpa = completedCredits ? points / completedCredits : null;
    const shownCgpa = cgpaMatch ? parseFloat(cgpaMatch[1]) : null;
    const forecastText = main.querySelector(".cp-mf-forecast b")?.textContent || "";
    const forecastMatch = forecastText.match(/\(([0-4](?:\.\d{1,2})?)\)/);

    const panel = el("section", "cp-cgpa-predictor");
    const title = el("h3", "", "CGPA predictor");
    const note = el("p", "cp-cgpa-note",
      "Select the expected grade for each current-semester subject.");
    const grid = el("div", "cp-cgpa-grid");
    const field = (label, value, step, max) => {
      const wrap = el("label", "cp-cgpa-field", label);
      const input = document.createElement("input");
      input.type = "number";
      input.min = "0";
      if (max) input.max = String(max);
      input.step = step;
      if (value !== null && value !== undefined) input.value = value;
      wrap.append(input);
      grid.append(wrap);
      return input;
    };
    const prevInput = field("Current CGPA",
      parsedCgpa !== null ? parsedCgpa.toFixed(2) : shownCgpa, "0.01", 4);
    const completedInput = field("Completed credits", completedCredits || null, "1");
    const targetInput = field("Target CGPA (optional)", null, "0.01", 4);

    const subjectBox = el("div", "cp-cgpa-subjects");
    const addSubjectRow = (subject = {}) => {
      const row = el("div", "cp-cgpa-subject");
      const name = document.createElement("input");
      name.type = "text";
      name.className = "cp-cgpa-subject-name";
      name.placeholder = "Subject";
      name.value = subject.name || "";
      name.readOnly = Boolean(subject.name);
      const credits = document.createElement("input");
      credits.type = "number";
      credits.className = "cp-cgpa-subject-credits";
      credits.min = "0.5";
      credits.max = "6";
      credits.step = "0.5";
      credits.value = subject.credits || 3;
      credits.title = "Credit hours";
      const select = document.createElement("select");
      select.className = "cp-cgpa-subject-grade";
      select.setAttribute("aria-label", `Expected grade for ${subject.name || "subject"}`);
      const placeholder = document.createElement("option");
      placeholder.value = "";
      placeholder.textContent = "Grade";
      select.append(placeholder);
      for (const [letter, gp] of GRADE_POINTS) {
        const option = document.createElement("option");
        option.value = String(gp);
        option.textContent = `${letter} · ${gp.toFixed(2)}`;
        if (letter === subject.grade) option.selected = true;
        select.append(option);
      }
      row.append(name, credits, select);
      subjectBox.append(row);
      return row;
    };
    if (subjects.length) subjects.forEach(addSubjectRow);
    else for (let i = 0; i < 5; i++) addSubjectRow();
    const addButton = el("button", "cp-cgpa-add", "+ Add subject");
    addButton.type = "button";
    addButton.addEventListener("click", () => { addSubjectRow(); render(); });

    const body = el("div", "cp-cgpa-body");
    panel.append(title, note, grid, subjectBox, addButton, body);
    const num = (input) => {
      const value = parseFloat(input.value);
      return Number.isFinite(value) ? value : null;
    };
    const render = () => {
      const prev = num(prevInput), done = num(completedInput), target = num(targetInput);
      const validGpa = (value) => value !== null && value >= 0 && value <= 4;
      let semPoints = 0, semCredits = 0, selected = 0, totalRows = 0;
      for (const row of subjectBox.querySelectorAll(".cp-cgpa-subject")) {
        const name = row.querySelector(".cp-cgpa-subject-name").value.trim();
        const credits = parseFloat(row.querySelector(".cp-cgpa-subject-credits").value);
        const gp = parseFloat(row.querySelector(".cp-cgpa-subject-grade").value);
        if (!name && !Number.isFinite(gp)) continue;
        totalRows++;
        if (!(credits > 0) || !(gp >= 0 && gp <= 4)) continue;
        semPoints += gp * credits;
        semCredits += credits;
        selected++;
      }
      if (!validGpa(prev) || !(done > 0) || !selected || selected < totalRows) {
        body.replaceChildren(el("p", "cp-cgpa-hint",
          forecastMatch
            ? `Select a grade for every subject. Course forecast currently suggests ${forecastMatch[1]} for one subject.`
            : "Select a grade for every subject to see semester GPA and predicted CGPA."));
        return;
      }
      const semesterGpa = semPoints / semCredits;
      const totalCredits = done + semCredits;
      const predicted = (prev * done + semesterGpa * semCredits) / totalCredits;
      const change = predicted - prev;
      const cards = el("div", "cp-cgpa-cards");
      for (const [label, value] of [
        ["Current CGPA", prev.toFixed(2)],
        ["Semester GPA", semesterGpa.toFixed(2)],
        ["Predicted CGPA", predicted.toFixed(2)],
        ["Change", `${change >= 0 ? "+" : ""}${change.toFixed(2)}`],
      ]) {
        const card = el("div", "cp-cgpa-card");
        card.append(el("span", "", label), el("b", "", value));
        cards.append(card);
      }
      const children = [cards, el("p", "cp-cgpa-hint",
        `Credits: ${done} completed + ${semCredits} current = ${totalCredits}`)];
      if (target !== null && validGpa(target)) {
        const needed = (target * totalCredits - prev * done) / semCredits;
        children.push(el("p", "cp-cgpa-hint",
          `For ${target.toFixed(2)} CGPA, semester GPA needed: ${
            needed <= 0 ? "already secured" : needed > 4 ? `${needed.toFixed(2)} (not possible)` : needed.toFixed(2)}`));
      }
      body.replaceChildren(...children);
    };
    panel.addEventListener("input", render);
    panel.addEventListener("change", render);
    render();
    if (anchorTable) {
      const anchor = anchorTable.parentElement?.classList.contains("cp-table-scroll")
        ? anchorTable.parentElement
        : anchorTable;
      own(panel, anchor.parentNode, anchor);
    } else {
      main.prepend(panel);
      undo.push(() => panel.remove());
    }
  }

  function celebration(main) {
    const notice = main.querySelector(".notification.success");
    if (
      !notice ||
      notice.dataset.cpCelebrated ||
      notice.style.display === "none" ||
      !/submitted|success/i.test(text(notice)) ||
      matchMedia("(prefers-reduced-motion: reduce)").matches
    )
      return;
    notice.dataset.cpCelebrated = "1";
    const canvas = el("canvas", "cp-confetti");
    canvas.setAttribute("aria-hidden", "true");
    own(canvas, document.body);
    const context = canvas.getContext("2d");
    if (!context) return;
    const colors = ["#6d6df2", "#22c55e", "#f59e0b", "#38bdf8", "#f472b6", "#facc15"];
    let width, height, particles = [];
    const resize = () => {
      width = canvas.width = innerWidth;
      height = canvas.height = innerHeight;
    };
    resize();
    for (const side of [-1, 1]) {
      for (let i = 0; i < 90; i++) {
        particles.push({
          x: side < 0 ? 0 : width,
          y: height * 0.72,
          vx: -side * (5 + Math.random() * 9),
          vy: -(8 + Math.random() * 9),
          size: 5 + Math.random() * 6,
          rotation: Math.random() * Math.PI,
          spin: (Math.random() - 0.5) * 0.35,
          color: colors[i % colors.length],
          circle: Math.random() < 0.35,
        });
      }
    }
    const started = performance.now();
    let frame;
    const tick = (time) => {
      const elapsed = time - started;
      context.clearRect(0, 0, width, height);
      context.globalAlpha = elapsed > 2000 ? Math.max(0, 1 - (elapsed - 2000) / 800) : 1;
      particles = particles.filter((particle) => particle.y < height + 30);
      for (const particle of particles) {
        particle.vy += 0.32;
        particle.vx *= 0.99;
        particle.x += particle.vx;
        particle.y += particle.vy;
        particle.rotation += particle.spin;
        context.save();
        context.translate(particle.x, particle.y);
        context.rotate(particle.rotation);
        context.fillStyle = particle.color;
        if (particle.circle) {
          context.beginPath();
          context.arc(0, 0, particle.size / 2, 0, Math.PI * 2);
          context.fill();
        } else context.fillRect(-particle.size / 2, -particle.size / 4, particle.size, particle.size / 2);
        context.restore();
      }
      if (elapsed < 2800 && particles.length) frame = requestAnimationFrame(tick);
      else canvas.remove();
    };
    frame = requestAnimationFrame(tick);
    undo.push(() => {
      cancelAnimationFrame(frame);
      delete notice.dataset.cpCelebrated;
    });
  }
  function run() {
    pending = false;
    const main = document.getElementById("main-content");
    if (!preferences.enabled) {
      destroy();
      return;
    }
    if (mounted && !mounted.isConnected) destroy();
    if (!main) return;
    mounted = main;
    for (const adapter of [
      ecard,
      grids,
      assignments,
      celebration,
      marksForecast,
      attendancePlanner,
      updatesTracker,
      cgpaPredictor,
      files,
      courseContents,
      timetable,
      panels,
      projects,
    ]) {
      const before = undo.length;
      try {
        adapter(main);
      } catch {
        for (const action of undo.splice(before).reverse()) action();
      }
    }
  }
  function schedule() {
    if (!pending) {
      pending = true;
      requestAnimationFrame(run);
    }
  }
  PortalSettings.subscribe((value) => {
    preferences = value;
    schedule();
  });
  PortalSettings.get().then((value) => {
    preferences = value;
    schedule();
  });
  function start() {
    new MutationObserver(schedule).observe(document.body, {
      childList: true,
      subtree: true,
    });
    schedule();
  }
  if (document.readyState === "loading")
    document.addEventListener("DOMContentLoaded", start, { once: true });
  else start();
})();
