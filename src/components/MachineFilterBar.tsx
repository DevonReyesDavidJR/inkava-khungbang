import React from 'react';
import {
  FACTORY_MACHINE_GROUPS,
  FACTORY_TECH_LABELS,
  getMachineTechnologies,
} from '../data/seedData';

interface MachineFilterBarProps {
  selectedTech: string;
  onSelectTech: (tech: string) => void;
  selectedMachine?: string;
  onSelectMachine?: (machine: string) => void;
  countsByTech?: Map<string, number>;
  totalCount?: number;
  className?: string;
}

export function matchesMachineSelection(
  machineValue: string | undefined | null,
  selectedTech: string,
  selectedMachine = 'ALL'
): boolean {
  if (selectedTech !== 'ALL') {
    const techs = getMachineTechnologies(machineValue);
    if (!techs.includes(selectedTech)) return false;
  }
  if (selectedMachine && selectedMachine !== 'ALL') {
    const raw = (machineValue ?? '').toLowerCase();
    const token = selectedMachine.toLowerCase().replace(/\s*\(.*?\)\s*/g, '').trim();
    if (!raw.includes(token)) return false;
  }
  return true;
}

export const MachineFilterBar: React.FC<MachineFilterBarProps> = ({
  selectedTech,
  onSelectTech,
  selectedMachine = 'ALL',
  onSelectMachine,
  countsByTech,
  totalCount,
  className = '',
}) => {
  const activeGroup = FACTORY_MACHINE_GROUPS.find((g) => g.label === selectedTech);
  const extraTechs = countsByTech
    ? Array.from(countsByTech.keys()).filter(
        (t) => t !== 'Chưa gán máy' && !FACTORY_TECH_LABELS.includes(t)
      )
    : [];
  const allTechs = [...FACTORY_TECH_LABELS, ...extraTechs];

  const handleTechClick = (tech: string) => {
    const next = selectedTech === tech ? 'ALL' : tech;
    onSelectTech(next);
    if (onSelectMachine) onSelectMachine('ALL');
  };

  return (
    <div className={`space-y-2 ${className}`}>
      <div className="flex flex-wrap items-center gap-1.5">
        <span className="text-[11px] font-semibold text-ink-muted mr-1">Bộ máy:</span>
        <button
          type="button"
          onClick={() => {
            onSelectTech('ALL');
            if (onSelectMachine) onSelectMachine('ALL');
          }}
          className={`min-h-[30px] rounded-full border px-2.5 py-0.5 text-xs font-semibold transition-colors ${
            selectedTech === 'ALL'
              ? 'border-ink-charcoal bg-ink-charcoal text-white'
              : 'border-ink-border bg-white text-slate-700 hover:bg-ink-well'
          }`}
        >
          Tất cả{typeof totalCount === 'number' ? ` (${totalCount})` : ''}
        </button>
        {allTechs.map((tech) => {
          const group = FACTORY_MACHINE_GROUPS.find((g) => g.label === tech);
          const count = countsByTech?.get(tech) ?? 0;
          const active = selectedTech === tech;
          return (
            <button
              key={tech}
              type="button"
              title={group ? `${group.label} - ${group.subtitle} (${group.machines.join(', ')})` : tech}
              onClick={() => handleTechClick(tech)}
              className={`min-h-[30px] rounded-full border px-2.5 py-0.5 text-xs font-semibold transition-colors ${
                active
                  ? 'border-ink-cobalt bg-ink-cobalt text-white'
                  : 'border-ink-border bg-white text-slate-700 hover:bg-ink-well'
              }`}
            >
              {tech}
              {count > 0 ? ` (${count})` : ''}
            </button>
          );
        })}
      </div>

      {activeGroup && onSelectMachine && (
        <div className="flex flex-wrap items-center gap-1.5 pl-1">
          <span className="text-[11px] font-semibold text-ink-muted mr-0.5">
            Máy {activeGroup.label}:
          </span>
          <button
            type="button"
            onClick={() => onSelectMachine('ALL')}
            className={`min-h-[26px] rounded-md border px-2 py-0.5 font-mono text-[11px] font-semibold transition-colors ${
              selectedMachine === 'ALL'
                ? 'border-ink-cobalt bg-ink-cobalt-soft text-ink-cobalt'
                : 'border-ink-border bg-white text-slate-600 hover:bg-ink-well'
            }`}
          >
            Tất cả
          </button>
          {activeGroup.machines.map((m) => {
            const mActive = selectedMachine === m;
            return (
              <button
                key={m}
                type="button"
                onClick={() => onSelectMachine(mActive ? 'ALL' : m)}
                className={`min-h-[26px] rounded-md border px-2 py-0.5 font-mono text-[11px] font-semibold transition-colors ${
                  mActive
                    ? 'border-ink-cobalt bg-ink-cobalt text-white'
                    : 'border-ink-border bg-white text-slate-700 hover:bg-ink-well'
                }`}
              >
                {m}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
};
