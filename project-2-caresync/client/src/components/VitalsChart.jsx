import React from "react";

export default function VitalsChart({ vitals }) {
  if (!vitals || vitals.length === 0) {
    return <p className="muted">No vitals history recorded yet.</p>;
  }

  const width = 560;
  const height = 210;
  const pad = { top: 20, right: 20, bottom: 32, left: 42 };
  const plotW = width - pad.left - pad.right;
  const plotH = height - pad.top - pad.bottom;

  const minY = 50;
  const maxY = 170;

  const xPos = (idx) => {
    if (vitals.length === 1) return pad.left + plotW / 2;
    return pad.left + (idx / (vitals.length - 1)) * plotW;
  };

  const yPos = (val) => {
    const clamped = Math.min(maxY, Math.max(minY, val));
    return pad.top + ((maxY - clamped) / (maxY - minY)) * plotH;
  };

  const makePath = (key) =>
    vitals
      .map((v, idx) => (v[key] != null ? `${idx === 0 ? "M" : "L"}${xPos(idx)},${yPos(v[key])}` : ""))
      .filter(Boolean)
      .join(" ");

  return (
    <svg viewBox={`0 0 ${width} ${height}`} className="vitals-svg" aria-label="Patient Vitals Trend">
      {[60, 90, 120, 150].map((tick) => {
        const y = yPos(tick);
        return (
          <g key={tick}>
            <line x1={pad.left} y1={y} x2={width - pad.right} y2={y} stroke="#e2e8f0" />
            <text x={pad.left - 8} y={y + 4} textAnchor="end" fontSize="11" fill="#64748b">
              {tick}
            </text>
          </g>
        );
      })}

      <path d={makePath("systolicBp")} fill="none" stroke="#e11d48" strokeWidth="2.5" />
      <path d={makePath("heartRate")} fill="none" stroke="#0284c7" strokeWidth="2.5" />
      <path d={makePath("spo2")} fill="none" stroke="#059669" strokeWidth="2.5" />

      {vitals.map((v, idx) => {
        const x = xPos(idx);
        return (
          <g key={v.id || idx}>
            {v.systolicBp != null && (
              <circle cx={x} cy={yPos(v.systolicBp)} r="4" fill="#e11d48">
                <title>{`${v.recordedAt}: BP ${v.systolicBp} mmHg`}</title>
              </circle>
            )}
            {v.heartRate != null && (
              <circle cx={x} cy={yPos(v.heartRate)} r="4" fill="#0284c7">
                <title>{`${v.recordedAt}: HR ${v.heartRate} bpm`}</title>
              </circle>
            )}
            {v.spo2 != null && (
              <circle cx={x} cy={yPos(v.spo2)} r="4" fill="#059669">
                <title>{`${v.recordedAt}: SpO2 ${v.spo2}%`}</title>
              </circle>
            )}
            <text x={x} y={height - 8} textAnchor="middle" fontSize="10.5" fill="#64748b">
              {v.recordedAt.slice(5)}
            </text>
          </g>
        );
      })}

      <g transform={`translate(${pad.left}, 8)`}>
        <circle cx="5" cy="5" r="4" fill="#e11d48" />
        <text x="14" y="9" fontSize="11" fill="#475569">Systolic BP</text>
        <circle cx="95" cy="5" r="4" fill="#0284c7" />
        <text x="104" y="9" fontSize="11" fill="#475569">Heart Rate</text>
        <circle cx="182" cy="5" r="4" fill="#059669" />
        <text x="191" y="9" fontSize="11" fill="#475569">SpO2 %</text>
      </g>
    </svg>
  );
}
