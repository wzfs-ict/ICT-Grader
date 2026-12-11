import React from 'react';
import { ArrowRight, RotateCcw } from 'lucide-react';
import { RubricScores } from '../types/grader';
import {
  convertRubricTotalTo100,
  ICT_CORE_VALUES_RUBRIC,
  sumRubric,
} from '../utils/rubric';

interface RubricGraderProps {
  studentName: string;
  rubric?: RubricScores;
  notes?: string;
  onChangeRubric: (rubric: RubricScores, score100: number) => void;
  onChangeNotes: (notes: string) => void;
  onNextStudent?: () => void;
}

const DEFAULT_RUBRIC: RubricScores = {
  completion: 0,
  problemSolving: 0,
  clarityNaming: 0,
  conductCollaboration: 0,
};

export const RubricGrader: React.FC<RubricGraderProps> = ({
  studentName,
  rubric,
  notes = '',
  onChangeRubric,
  onChangeNotes,
  onNextStudent,
}) => {
  const current: RubricScores = rubric || DEFAULT_RUBRIC;
  const total16 = sumRubric(current);
  const converted100 = convertRubricTotalTo100(total16);

  const setCriterion = (key: keyof RubricScores, val: 1 | 2 | 3 | 4) => {
    const next: RubricScores = {
      ...current,
      [key]: val,
    };
    const nextTotal = sumRubric(next);
    onChangeRubric(next, convertRubricTotalTo100(nextTotal));
  };

  const applyPreset = (val: 1 | 2 | 3 | 4) => {
    const next: RubricScores = {
      completion: val,
      problemSolving: val,
      clarityNaming: val,
      conductCollaboration: val,
    };
    onChangeRubric(next, convertRubricTotalTo100(val * 4));
  };

  const resetRubric = () => {
    onChangeRubric({ ...DEFAULT_RUBRIC }, 0);
  };

  return (
    <div className="p-4 bg-slate-50/90 dark:bg-slate-950/80 border-t border-slate-200 dark:border-slate-800 space-y-3">
      {/* Header row with quick presets and exact 16 -> 100 conversion readout */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="text-xs font-semibold text-slate-900 dark:text-slate-100">
            ICT Core Values Rubric — {studentName}
          </div>
          <div className="text-[11px] text-slate-500 dark:text-slate-400">
            Click 1–4 per criterion. Exact school scale: 16→100, 15→96, 14→93, 13→89, 12→85, 11→81, 10→78, 9→74, 8→70, 7→65, 1–6→60.
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => applyPreset(4)}
            className="px-2.5 py-1 text-xs font-medium rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:border-blue-500 cursor-pointer tabular-nums"
          >
            All 4s (100)
          </button>
          <button
            type="button"
            onClick={() => applyPreset(3)}
            className="px-2.5 py-1 text-xs font-medium rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:border-blue-500 cursor-pointer tabular-nums"
          >
            All 3s (85)
          </button>
          <button
            type="button"
            onClick={resetRubric}
            className="inline-flex items-center gap-1 px-2 py-1 text-xs font-medium rounded-md text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-200 cursor-pointer"
            title="Clear rubric"
          >
            <RotateCcw className="w-3 h-3" />
            Reset
          </button>

          <div className="pl-3 ml-1 border-l border-slate-200 dark:border-slate-700 flex items-baseline gap-2 font-mono tabular-nums">
            <span className="text-xs text-slate-500 dark:text-slate-400">{total16}/16</span>
            <span className="text-slate-300 dark:text-slate-600">→</span>
            <span className="text-base font-bold text-blue-600 dark:text-blue-400">
              {converted100}
            </span>
            <span className="text-[11px] text-slate-400">/100</span>
          </div>
        </div>
      </div>

      {/* Compact 4-row clickable rubric matrix */}
      <div className="space-y-1.5">
        {ICT_CORE_VALUES_RUBRIC.map((criterion) => {
          const selectedScore = current[criterion.id];
          return (
            <div
              key={criterion.id}
              className="grid grid-cols-1 lg:grid-cols-12 gap-2 items-center py-1.5 px-2.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800"
            >
              <div className="lg:col-span-4 pr-2">
                <div className="text-xs font-semibold text-slate-900 dark:text-slate-100 leading-tight">
                  {criterion.title}
                </div>
                <div className="text-[11px] text-slate-500 dark:text-slate-400">
                  {criterion.coreValue}
                </div>
              </div>

              <div className="lg:col-span-8 grid grid-cols-2 sm:grid-cols-4 gap-1.5">
                {criterion.levels.map((level) => {
                  const isActive = selectedScore === level.score;
                  return (
                    <button
                      key={level.score}
                      type="button"
                      onClick={() => setCriterion(criterion.id, level.score)}
                      className={`text-left px-2.5 py-1.5 rounded-md border text-xs transition-colors cursor-pointer ${
                        isActive
                          ? 'bg-blue-600 border-blue-600 text-white'
                          : 'bg-slate-50 dark:bg-slate-950 border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-300 hover:border-blue-400 dark:hover:border-blue-500'
                      }`}
                    >
                      <div className="flex items-baseline gap-1.5">
                        <span
                          className={`font-mono font-bold tabular-nums ${
                            isActive ? 'text-white' : 'text-slate-900 dark:text-slate-100'
                          }`}
                        >
                          {level.score}
                        </span>
                        <span
                          className={`text-[11px] leading-tight truncate ${
                            isActive ? 'text-blue-50' : 'text-slate-600 dark:text-slate-400'
                          }`}
                          title={level.label}
                        >
                          {level.label}
                        </span>
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>
          );
        })}
      </div>

      {/* Notes & Next Student shortcut */}
      <div className="flex flex-wrap items-center gap-2 pt-1">
        <input
          type="text"
          value={notes}
          onChange={(e) => onChangeNotes(e.target.value)}
          placeholder="Optional feedback / note for Marks Log..."
          className="flex-1 min-w-[220px] px-3 py-1.5 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-500/40"
        />
        {onNextStudent && (
          <button
            type="button"
            onClick={onNextStudent}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 hover:opacity-90 transition-opacity cursor-pointer whitespace-nowrap shrink-0"
          >
            Next Student
            <ArrowRight className="w-3.5 h-3.5" />
          </button>
        )}
      </div>
    </div>
  );
};
