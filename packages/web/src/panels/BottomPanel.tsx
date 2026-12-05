import { lazy, Suspense } from 'react';
import { useApp, type BottomTab } from '../app/store';
import { DataPreview } from './bottom/DataPreview';
import { CallLog } from './bottom/CallLog';
import { RunsTab } from './bottom/RunsTab';
import { PoliciesTab } from './bottom/PoliciesTab';
import { YamlTab } from './bottom/YamlTab';

const LineageTab = lazy(() => import('./bottom/LineageTab'));

const TABS: { id: BottomTab; label: string }[] = [
  { id: 'data', label: 'Data preview' },
  { id: 'calls', label: 'Call log' },
  { id: 'lineage', label: 'Lineage' },
  { id: 'runs', label: 'Run history' },
  { id: 'policies', label: 'Policies' },
  { id: 'yaml', label: 'pipeline.yaml' },
];

export function BottomPanel() {
  const { bottomTab, setBottomTab } = useApp();
  return (
    <div className="flex h-full min-h-0 flex-col bg-white">
      <div className="flex h-11 shrink-0 items-center border-b border-line-soft px-3">
        <div className="tablist" role="tablist">
          {TABS.map((t) => (
            <button
              key={t.id}
              role="tab"
              aria-selected={bottomTab === t.id}
              className={`tab ${bottomTab === t.id ? 'tab-active' : ''}`}
              onClick={() => setBottomTab(t.id)}
              data-testid={`tab-${t.id}`}
            >
              {t.label}
            </button>
          ))}
        </div>
      </div>
      <div className="min-h-0 flex-1">
        {bottomTab === 'data' && <DataPreview />}
        {bottomTab === 'calls' && <CallLog />}
        {bottomTab === 'lineage' && (
          <Suspense fallback={null}>
            <LineageTab />
          </Suspense>
        )}
        {bottomTab === 'runs' && <RunsTab />}
        {bottomTab === 'policies' && <PoliciesTab />}
        {bottomTab === 'yaml' && <YamlTab />}
      </div>
    </div>
  );
}
