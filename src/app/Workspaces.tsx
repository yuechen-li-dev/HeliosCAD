import './workspaces.css';

export const areas = {
  Project: { title: 'Deliverables, revisions & mail', icon: 'M3 4h18v16H3ZM9 4v16M15 4v16M5 8h2M5 11h2M11 8h2M17 8h2M17 11h2M17 14h2' },
  Design: { title: 'Design', icon: 'M12 2 2.8 7v10l9.2 5 9.2-5V7L12 2ZM3 7l9 5 9-5m-9 5v10' },
  CAM: { title: 'Machining', icon: 'M8 2h8v6l-2 2v5h-4v-5L8 8ZM8 7h8m-6 6 4-2M2 14h4v5h12v-5h4v8H2Z' },
  FEA: { title: 'Structural analysis', icon: 'M2 6l10-3 10 4v13l-10-4-10 3ZM12 3v13M2 6l10 10L22 7M2 19 12 3l10 17' },
  Quality: { title: 'Inspection & capability', icon: 'M4 3v13h16V3M4 8h16M8 4v4m4-5v5m4-4v4M9 20l2 2 5-5' },
  Quotes: { title: 'Quoting', icon: 'M5 2h14v20l-3-2-4 2-4-2-3 2ZM9 7h6m-6 4h6m-6 4h3' },
};
export type Area = keyof typeof areas;
export type DesignArea = Exclude<Area,'Quotes'>;

export function AreaIcon({area}:{area:Area}) {
  return <svg className="area-icon" width="18" height="18" viewBox="0 0 24 24" fill="none"
    stroke="currentColor" strokeWidth="1.55" strokeLinejoin="round" strokeLinecap="round" aria-hidden="true">
    <path d={areas[area].icon}/>
  </svg>;
}

export function WorkspaceTitle({area,mode,part}:{area:Area;mode:string;part?:string}) {
  return <div className="area-title">
    <strong><AreaIcon area={area}/>{area}</strong>
    <span>{mode}</span>{part&&<b title={part}>{part}</b>}
  </div>;
}
