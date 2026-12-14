import type { AppUser, LeaveApplication, ShiftRosterRecord, UserRole } from "@/lib/api-client"
import {
  OVERLAY_CODE_CONFIG,
  SHIFT_TYPE_CONFIG,
  getGhanaPublicHolidayName,
  isFieldShiftDepartment,
  resolveUserDaySchedule,
  type ShiftDisplayCode,
} from "@/lib/shift-schedule"

const WEEKDAY_SHORT = ["Su", "Mo", "Tu", "We", "Th", "Fr", "Sa"]
const WEEKDAY_FULL = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"]

const ROLE_LABELS: Record<UserRole, string> = {
  md: "MD",
  ciso: "CISO",
  director: "Director",
  supervisor: "Dept Head",
  hr: "HR",
  admin: "Admin",
  employee: "Staff",
}

const PRINT_CELL_STYLES: Record<ShiftDisplayCode, { bg: string; fg: string; border: string }> = {
  M: { bg: "#dbeafe", fg: "#1e3a8a", border: "#93c5fd" },
  A: { bg: "#fef3c7", fg: "#78350f", border: "#fcd34d" },
  N: { bg: "#e0e7ff", fg: "#312e81", border: "#a5b4fc" },
  F: { bg: "#ccfbf1", fg: "#134e4a", border: "#5eead4" },
  S: { bg: "#ffedd5", fg: "#7c2d12", border: "#fdba74" },
  OFF: { bg: "#f1f5f9", fg: "#475569", border: "#cbd5e1" },
  L: { bg: "#ffe4e6", fg: "#881337", border: "#fda4af" },
  PH: { bg: "#f3e8ff", fg: "#581c87", border: "#d8b4fe" },
}

export interface ShiftRosterExportParams {
  title: string
  scopeSubtitle: string
  monthName: string
  year: number
  monthDays: string[]
  monthHolidays: Array<{ date: string; name: string }>
  staffList: AppUser[]
  rosterByUserDate: Map<string, ShiftRosterRecord>
  leaveByUserDate: Map<string, LeaveApplication>
  exportedByName: string
  isPersonalOnly?: boolean
}

function escapeCsvCell(raw: string, neutralizeFormula = false): string {
  let str = String(raw ?? "")
  if (neutralizeFormula && /^[=+\-@\t\r]/.test(str)) {
    str = `'${str}`
  }
  return `"${str.replace(/"/g, '""')}"`
}

function escapeHtml(raw: string): string {
  return String(raw ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;")
}

function slugifyFilename(value: string): string {
  return (
    value
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 48) || "shift-roster"
  )
}

export function exportShiftRosterCsv(params: ShiftRosterExportParams): string {
  const {
    title,
    monthName,
    year,
    monthDays,
    staffList,
    rosterByUserDate,
    leaveByUserDate,
    isPersonalOnly = false,
  } = params

  const monthNum = monthDays[0]?.slice(0, 7) || `${year}`
  const rows: string[][] = []

  if (isPersonalOnly && staffList.length === 1) {
    const user = staffList[0]
    const uid = user.uid || user.id
    rows.push([
      "Date",
      "Weekday",
      "Shift Code",
      "Shift / Status",
      "Start Time",
      "End Time",
      "Duty Station / Site",
      "Ghana Public Holiday",
      "Notes",
    ])

    for (const iso of monthDays) {
      const dt = new Date(`${iso}T00:00:00Z`)
      const dow = dt.getUTCDay()
      const rosterEntry = rosterByUserDate.get(`${uid}__${iso}`) || null
      const leaveEntry = leaveByUserDate.get(`${uid}__${iso}`) || null
      const resolved = resolveUserDaySchedule({ user, isoDate: iso, rosterEntry, leaveEntry })
      rows.push([
        iso,
        WEEKDAY_FULL[dow],
        resolved.isPublicHolidayDuty ? `${resolved.code} (PH Duty)` : resolved.code,
        resolved.meta.label,
        resolved.rosterEntry?.startTime || (resolved.meta.isWorkingShift ? "08:00" : ""),
        resolved.rosterEntry?.endTime || (resolved.meta.isWorkingShift ? "17:00" : ""),
        resolved.rosterEntry?.location || (resolved.meta.isWorkingShift ? "ECG Accra West (Avenor)" : ""),
        resolved.holidayName || "",
        resolved.rosterEntry?.notes || "",
      ])
    }
  } else {
    const dayHeaders = monthDays.map((iso) => {
      const dt = new Date(`${iso}T00:00:00Z`)
      const dow = WEEKDAY_SHORT[dt.getUTCDay()]
      const ph = getGhanaPublicHolidayName(iso)
      return `${iso.slice(8)} ${dow}${ph ? " [PH]" : ""}`
    })

    rows.push([
      "Staff Name",
      "Role Tier",
      "Department",
      "Schedule Track",
      ...dayHeaders,
      "Working Days",
      "Field / Rotating Days",
      "PH Duty Days",
      "Off / Weekend",
      "Ghana PH Off",
      "Leave Days",
    ])

    for (const staff of staffList) {
      const uid = staff.uid || staff.id
      const isField = isFieldShiftDepartment(staff.department)
      let workingDays = 0
      let fieldOrRotating = 0
      let phDutyDays = 0
      let offDays = 0
      let phOffDays = 0
      let leaveDays = 0

      const dayCells = monthDays.map((iso) => {
        const rosterEntry = rosterByUserDate.get(`${uid}__${iso}`) || null
        const leaveEntry = leaveByUserDate.get(`${uid}__${iso}`) || null
        const resolved = resolveUserDaySchedule({ user: staff, isoDate: iso, rosterEntry, leaveEntry })

        if (resolved.isExpectedOnDuty) {
          workingDays += 1
          if (resolved.code === "F" || resolved.code === "A" || resolved.code === "N" || resolved.code === "S") {
            fieldOrRotating += 1
          }
          if (resolved.isPublicHolidayDuty) phDutyDays += 1
        } else if (resolved.code === "L") {
          leaveDays += 1
        } else if (resolved.code === "PH") {
          phOffDays += 1
        } else {
          offDays += 1
        }

        return resolved.isPublicHolidayDuty ? `${resolved.code} (PH)` : resolved.code
      })

      rows.push([
        staff.name,
        ROLE_LABELS[staff.role] || "Staff",
        staff.department,
        isField ? "24/7 Field / Shift" : "Mon-Fri Office",
        ...dayCells,
        String(workingDays),
        String(fieldOrRotating),
        String(phDutyDays),
        String(offDays),
        String(phOffDays),
        String(leaveDays),
      ])
    }
  }

  const csvBody = rows
    .map((cols, rowIdx) =>
      cols
        .map((cell, colIdx) => escapeCsvCell(cell, rowIdx > 0 && colIdx < 4))
        .join(","),
    )
    .join("\r\n")

  const fileName = `ecg-${slugifyFilename(title)}-${monthNum}.csv`
  const blob = new Blob([`\uFEFF${csvBody}`], { type: "text/csv;charset=utf-8;" })
  const url = URL.createObjectURL(blob)
  const link = document.createElement("a")
  link.href = url
  link.download = fileName
  document.body.appendChild(link)
  link.click()
  document.body.removeChild(link)
  setTimeout(() => URL.revokeObjectURL(url), 1000)

  return `${monthName} ${year} (${fileName})`
}

export function printShiftRosterCalendar(params: ShiftRosterExportParams): boolean {
  if (typeof document === "undefined") return false

  const {
    title,
    scopeSubtitle,
    monthName,
    year,
    monthDays,
    monthHolidays,
    staffList,
    rosterByUserDate,
    leaveByUserDate,
    exportedByName,
  } = params

  const generatedAt = new Date().toLocaleString("en-GH", {
    dateStyle: "medium",
    timeStyle: "short",
  })

  const legendItems = [
    ...Object.values(SHIFT_TYPE_CONFIG).map((cfg) => ({ code: cfg.code, label: cfg.shortLabel })),
    { code: OVERLAY_CODE_CONFIG.L.code, label: OVERLAY_CODE_CONFIG.L.shortLabel },
    { code: OVERLAY_CODE_CONFIG.PH.code, label: OVERLAY_CODE_CONFIG.PH.shortLabel },
  ]
    .map((item) => {
      const style = PRINT_CELL_STYLES[item.code]
      return `<span class="legend-item"><span class="legend-chip" style="background:${style.bg};color:${style.fg};border-color:${style.border}">${escapeHtml(item.code)}</span>${escapeHtml(item.label)}</span>`
    })
    .join("")

  const holidaysHtml =
    monthHolidays.length > 0
      ? `<div class="holiday-bar"><strong>Ghana Public Holidays (${escapeHtml(monthName)} ${year}):</strong> ${monthHolidays
          .map((h) => `<span class="holiday-pill">${escapeHtml(h.date.slice(5))} · ${escapeHtml(h.name)}</span>`)
          .join(" ")}</div>`
      : ""

  const headerDayCells = monthDays
    .map((iso) => {
      const dt = new Date(`${iso}T00:00:00Z`)
      const dow = dt.getUTCDay()
      const weekend = dow === 0 || dow === 6
      const holiday = getGhanaPublicHolidayName(iso)
      const classes = [
        "day-th",
        weekend ? "wknd" : "",
        holiday ? "ph-col" : "",
      ]
        .filter(Boolean)
        .join(" ")
      return `<th class="${classes}"><div class="dow">${WEEKDAY_SHORT[dow]}</div><div class="dom">${Number(iso.slice(8))}</div>${holiday ? '<div class="ph-tag">PH</div>' : ""}</th>`
    })
    .join("")

  const bodyRows = staffList
    .map((staff) => {
      const uid = staff.uid || staff.id
      const isField = isFieldShiftDepartment(staff.department)
      const roleLabel = ROLE_LABELS[staff.role] || "Staff"
      let workingTotal = 0

      const cells = monthDays
        .map((iso) => {
          const rosterEntry = rosterByUserDate.get(`${uid}__${iso}`) || null
          const leaveEntry = leaveByUserDate.get(`${uid}__${iso}`) || null
          const resolved = resolveUserDaySchedule({ user: staff, isoDate: iso, rosterEntry, leaveEntry })
          if (resolved.isExpectedOnDuty) workingTotal += 1
          const st = PRINT_CELL_STYLES[resolved.code]
          const isDashed =
            resolved.source !== "roster" && resolved.source !== "leave" && resolved.source !== "public_holiday"
          const tdClasses = ["day-td", resolved.isWeekend ? "wknd" : "", resolved.holidayName ? "ph-col" : ""]
            .filter(Boolean)
            .join(" ")
          const dot = resolved.isPublicHolidayDuty ? '<span class="ph-dot"></span>' : ""
          return `<td class="${tdClasses}"><div class="shift-box" style="background:${st.bg};color:${st.fg};border-color:${st.border};border-style:${isDashed ? "dashed" : "solid"}">${escapeHtml(resolved.code)}${dot}</div></td>`
        })
        .join("")

      return `<tr>
        <td class="staff-td">
          <div class="staff-name">${escapeHtml(staff.name)}</div>
          <div class="staff-meta">${escapeHtml(roleLabel)} · ${escapeHtml(staff.department)} · ${isField ? "24/7" : "Mon–Fri"}</div>
        </td>
        ${cells}
        <td class="total-td">${workingTotal}</td>
      </tr>`
    })
    .join("")

  const html = `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <title>${escapeHtml(title)} — ${escapeHtml(monthName)} ${year}</title>
  <style>
    @page { size: A4 landscape; margin: 9mm; }
    * { box-sizing: border-box; -webkit-print-color-adjust: exact !important; print-color-adjust: exact !important; }
    body { font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Arial, sans-serif; color: #0f172a; margin: 0; padding: 0; font-size: 10px; }
    .header { display: flex; justify-content: space-between; align-items: flex-start; border-bottom: 2px solid #002366; padding-bottom: 8px; margin-bottom: 8px; }
    .org { font-size: 10px; font-weight: 700; color: #2b547e; letter-spacing: 0.04em; text-transform: uppercase; }
    h1 { margin: 2px 0; font-size: 15px; color: #002366; }
    .sub { font-size: 10px; color: #475569; }
    .meta-right { text-align: right; font-size: 9.5px; color: #475569; line-height: 1.45; }
    .legend { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; background: #f8fafc; border: 1px solid #cbd5e1; border-radius: 5px; padding: 5px 8px; margin-bottom: 7px; font-size: 9px; }
    .legend-item { display: inline-flex; align-items: center; gap: 4px; }
    .legend-chip { display: inline-block; padding: 1px 4px; border: 1px solid; border-radius: 3px; font-family: monospace; font-weight: 700; font-size: 8.5px; }
    .holiday-bar { background: #faf5ff; border: 1px solid #d8b4fe; color: #581c87; border-radius: 5px; padding: 4px 8px; margin-bottom: 7px; font-size: 9px; }
    .holiday-pill { display: inline-block; background: #ffffff; border: 1px solid #d8b4fe; border-radius: 3px; padding: 1px 5px; margin-left: 4px; font-weight: 600; }
    table { width: 100%; border-collapse: collapse; table-layout: fixed; }
    th, td { border: 1px solid #cbd5e1; padding: 2px 1px; vertical-align: middle; }
    thead th { background: #f1f5f9; color: #002366; font-weight: 700; }
    .staff-th { width: 155px; text-align: left; padding: 4px 6px; font-size: 9px; }
    .total-th { width: 32px; text-align: center; font-size: 8.5px; }
    .day-th { text-align: center; padding: 2px 0; }
    .dow { font-size: 7.5px; font-weight: 600; opacity: 0.78; line-height: 1.1; }
    .dom { font-size: 9px; font-weight: 700; line-height: 1.15; }
    .ph-tag { font-size: 7px; font-weight: 800; color: #6b21a8; line-height: 1; }
    .wknd { background: #e2e8f0 !important; }
    .ph-col { background: #f3e8ff !important; }
    .staff-td { padding: 3px 6px; text-align: left; overflow: hidden; }
    .staff-name { font-weight: 700; font-size: 9px; color: #002366; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
    .staff-meta { font-size: 7.5px; color: #475569; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
    .day-td { text-align: center; padding: 2px 1px; }
    .shift-box { position: relative; display: flex; align-items: center; justify-content: center; height: 18px; border: 1px solid; border-radius: 3px; font-family: monospace; font-size: 8px; font-weight: 700; }
    .ph-dot { position: absolute; top: -2px; right: -2px; width: 5px; height: 5px; border-radius: 50%; background: #7e22ce; border: 1px solid #ffffff; }
    .total-td { text-align: center; font-weight: 700; font-size: 9px; color: #002366; background: #f8fafc; }
    tr { page-break-inside: avoid; }
    .signatures { margin-top: 14px; display: flex; justify-content: space-between; gap: 24px; page-break-inside: avoid; }
    .sig-box { flex: 1; border-top: 1px solid #64748b; padding-top: 4px; font-size: 9px; color: #334155; }
    .sig-box strong { display: block; color: #002366; margin-bottom: 2px; }
  </style>
</head>
<body>
  <div class="header">
    <div>
      <div class="org">Electricity Company of Ghana (ECG) — Accra West Region (Avenor)</div>
      <h1>${escapeHtml(title)} · ${escapeHtml(monthName)} ${year}</h1>
      <div class="sub">${escapeHtml(scopeSubtitle)}</div>
    </div>
    <div class="meta-right">
      <div><strong>Prepared by:</strong> ${escapeHtml(exportedByName)}</div>
      <div><strong>Generated:</strong> ${escapeHtml(generatedAt)}</div>
      <div><strong>Staff Count:</strong> ${staffList.length}</div>
    </div>
  </div>

  <div class="legend">
    <strong>Shift Key:</strong>
    ${legendItems}
    <span style="margin-left:auto;color:#6b21a8;">● Purple dot = Field shift on Ghana Public Holiday</span>
  </div>

  ${holidaysHtml}

  <table>
    <thead>
      <tr>
        <th class="staff-th">Staff Member · Tier &amp; Track</th>
        ${headerDayCells}
        <th class="total-th">Duty<br/>Days</th>
      </tr>
    </thead>
    <tbody>
      ${bodyRows}
    </tbody>
  </table>

  <div class="signatures">
    <div class="sig-box">
      <strong>Department Head / Supervisor</strong>
      Name, Signature &amp; Date
    </div>
    <div class="sig-box">
      <strong>Directorate Head / HR Approval</strong>
      Name, Signature &amp; Date
    </div>
    <div class="sig-box">
      <strong>Official Notice Board Verification</strong>
      ECG Accra West — Avenor Regional Office
    </div>
  </div>
</body>
</html>`

  const iframe = document.createElement("iframe")
  iframe.setAttribute("aria-hidden", "true")
  iframe.style.position = "fixed"
  iframe.style.right = "0"
  iframe.style.bottom = "0"
  iframe.style.width = "0"
  iframe.style.height = "0"
  iframe.style.border = "0"
  document.body.appendChild(iframe)

  const cleanup = () => {
    if (iframe.parentNode) {
      iframe.parentNode.removeChild(iframe)
    }
  }

  const doc = iframe.contentWindow?.document
  if (!doc || !iframe.contentWindow) {
    cleanup()
    return false
  }

  doc.open()
  doc.write(html)
  doc.close()

  const win = iframe.contentWindow
  const triggerPrint = () => {
    try {
      win.focus()
      win.print()
    } finally {
      setTimeout(cleanup, 1500)
    }
  }

  // Wait one frame for layout & print styles to settle before printing
  setTimeout(triggerPrint, 180)
  return true
}
