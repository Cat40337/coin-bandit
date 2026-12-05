import { memo } from "react";
import { digitPaths, unlitDigitPath } from "../platform/seven-segment";

export const ScoreMeter = memo(function ScoreMeter({ score }: { score: number }) {
  const value = String(score);
  const positions = value.padStart(5, " ");
  return (
    <div className="score-meter" data-wide={value.length > 7}>
      <span className="score-legend" id="team-name">本局积分</span>
      <output className="score-lens" id="score" aria-labelledby="team-name">
        <span className="score-reading">{value}</span>
        <svg aria-hidden="true" focusable="false" viewBox={`0 0 ${positions.length * 16 - 2} 24`} preserveAspectRatio="xMaxYMid meet">
          {Array.from(positions, (digit, i) => (
            <g key={positions.length - i} transform={`translate(${i * 16} 0)`}>
              <path className="segment-off" d={unlitDigitPath} />
              {digit !== " " && <path className="segment-on" d={digitPaths[Number(digit)]} />}
            </g>
          ))}
        </svg>
      </output>
    </div>
  );
});
