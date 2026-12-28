import { memo } from 'react';
import type { ModelSession } from '@aetheris/cad';
import type { ThemeName } from './types';
import { Viewport } from '../viewport/Viewport';

// Show only the current CAD revision, without selections or PMI from Design.
export const DesignReference = memo(function DesignReference({model,theme}:{model:ModelSession; theme:ThemeName}) {
  return <div className="design-reference">
    <Viewport model={model} theme={theme} displayMode="edges" selectedEntityId={null} selectedTopologyId={null}
      selectionMode="face" onSelect={()=>{}} pmiStyle="markers" pmiAnnotations={[]} viewMode="perspective" viewCommand="iso-1"/>
  </div>;
});
