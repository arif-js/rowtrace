import { lazy, Suspense, useEffect, useRef, useState } from 'react';
import { useApp } from './store';
import { TopBar } from './TopBar';
import { Sidebar } from './Sidebar';
import { PipelineCanvas } from '../canvas/PipelineCanvas';
import { RightPanel } from '../panels/RightPanel';
import { BottomPanel } from '../panels/BottomPanel';

const SettingsDialog = lazy(() => import('../panels/SettingsDialog'));

export function Workspace() {
  const { settingsOpen, selected, runAll, runStep, session, doc, importDataFiles } = useApp();
  const [bottomHeight, setBottomHeight] = useState(300);
  const [dragOver, setDragOver] = useState(false);
  const dragging = useRef(false);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const mod = e.ctrlKey || e.metaKey;
      if (!mod) return;
      if (e.key === 'Enter' && e.shiftKey) {
        e.preventDefault();
        void runAll();
      } else if (e.key === 'Enter') {
        e.preventDefault();
        const id = useApp.getState().selected;
        if (id) void runStep(id);
      } else if (e.key.toLowerCase() === 's') {
        e.preventDefault();
        const st = useApp.getState();
        if (st.session && st.doc) {
          void st.session
            .writePipelineText(st.yamlText)
            .then(() => st.toast('success', 'Saved pipeline.yaml'));
        }
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [runAll, runStep, selected, session, doc]);

  useEffect(() => {
    const move = (e: MouseEvent) => {
      if (!dragging.current) return;
      setBottomHeight(
        Math.min(window.innerHeight - 200, Math.max(120, window.innerHeight - e.clientY)),
      );
    };
    const up = () => (dragging.current = false);
    window.addEventListener('mousemove', move);
    window.addEventListener('mouseup', up);
    return () => {
      window.removeEventListener('mousemove', move);
      window.removeEventListener('mouseup', up);
    };
  }, []);

  return (
    <div
      className="flex h-full flex-col"
      onDragOver={(e) => {
        if (e.dataTransfer.types.includes('Files')) {
          e.preventDefault();
          setDragOver(true);
        }
      }}
      onDragLeave={(e) => {
        if (e.currentTarget === e.target) setDragOver(false);
      }}
      onDrop={(e) => {
        if (!e.dataTransfer.files.length) return;
        e.preventDefault();
        setDragOver(false);
        void importDataFiles([...e.dataTransfer.files]);
      }}
    >
      <TopBar />
      <div className="flex min-h-0 flex-1">
        <Sidebar />
        <div className="flex min-w-0 flex-1 flex-col">
          <div className="relative min-h-0 flex-1">
            <PipelineCanvas />
            {dragOver && (
              <div className="pointer-events-none absolute inset-2 z-20 flex items-center justify-center rounded-xl border-2 border-dashed border-cobalt bg-cobalt-soft/80 text-cobalt-dark">
                Drop CSV, Parquet or JSON files to import them. They stay in this browser.
              </div>
            )}
          </div>
          <div
            className="group flex h-1.5 shrink-0 cursor-row-resize items-center justify-center border-t border-line bg-white hover:bg-cobalt-soft"
            onMouseDown={() => (dragging.current = true)}
            role="separator"
            aria-orientation="horizontal"
            aria-label="Resize bottom panel"
          >
            <span className="h-[3px] w-8 rounded-full bg-line-strong group-hover:bg-cobalt" />
          </div>
          <div style={{ height: bottomHeight }} className="min-h-0 bg-white">
            <BottomPanel />
          </div>
        </div>
        <RightPanel />
      </div>
      {settingsOpen && (
        <Suspense fallback={null}>
          <SettingsDialog />
        </Suspense>
      )}
    </div>
  );
}
