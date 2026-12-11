'use client';

import { Crosshair, Link2, Minus, Plus } from 'lucide-react';
import { useMemo, useState } from 'react';
import type { Campaign } from '../lib/contracts';
import { Empty, Panel } from './ui';

type Graph = NonNullable<Campaign['graph']>;
type Point = { x: number; y: number };
const clamp = (value: number, min: number, max: number) => Math.max(min, Math.min(value, max));

function forceLayout(graph?: Graph) {
  const points = new Map<string, Point>();
  if (!graph?.nodes.length) return points;
  graph.nodes.forEach((node, index) => {
    const radius = Math.sqrt(index) * 11;
    const angle = index * 2.399963;
    points.set(node.id, { x: 50 + radius * Math.sin(angle), y: 47 + radius * Math.cos(angle) });
  });
  const positions = [...points.values()];
  const links = graph.edges.flatMap(({ source, target }) => {
    const a = points.get(source);
    const b = points.get(target);
    return a && b && a !== b ? [[a, b]] : [];
  });
  for (let tick = 0; tick < 90; tick++) {
    const cooling = 1 - tick / 95;
    for (let index = 0; index < positions.length; index++) {
      const a = positions[index];
      for (let other = index + 1; other < positions.length; other++) {
        const b = positions[other];
        const dx = b.x - a.x || 0.01;
        const dy = b.y - a.y;
        const distance = Math.max(1, Math.hypot(dx, dy));
        const push = cooling * 42 / (distance * distance);
        a.x -= dx * push; b.x += dx * push;
        a.y -= dy * push; b.y += dy * push;
      }
    }
    for (const [a, b] of links) {
      const distance = Math.max(1, Math.hypot(b.x - a.x, b.y - a.y));
      const pull = (distance - 36) / distance * cooling * 0.09;
      const dx = (b.x - a.x) * pull;
      const dy = (b.y - a.y) * pull;
      a.x += dx; b.x -= dx;
      a.y += dy; b.y -= dy;
    }
    for (const point of positions) {
      point.x = clamp(point.x + (50 - point.x) * 0.02, 13, 87);
      point.y = clamp(point.y + (48 - point.y) * 0.02, 14, 78);
    }
  }
  return points;
}

export function CampaignGraph({ campaign }: { campaign: Campaign }) {
  const { graph, evidence } = campaign;
  const [selected, select] = useState<string>();
  const [zoom, setZoom] = useState(1);
  const positions = useMemo(() => forceLayout(graph), [graph]);
  const nodes = graph?.nodes ?? [];
  const edges = graph?.edges ?? [];
  const names = new Map(nodes.map((node) => [node.id, node.label]));
  const currentEdge = edges.find((edge) => edge.id === selected);
  const shown = currentEdge ? evidence.filter((item) => item.id === currentEdge.evidenceId) : evidence;

  return <div className="form-layout graph-layout">
    <Panel title="Campaign knowledge graph" description="Select a link to inspect what connects its indicators." action={<Crosshair size={18} />}>
      {nodes.length ? <div className="network">
        <div className="graph-controls">
          <button className="icon-button" aria-label="Zoom in" onClick={() => setZoom(Math.min(1.8, zoom + 0.2))}><Plus size={17} /></button>
          <button className="icon-button" aria-label="Zoom out" onClick={() => setZoom(Math.max(0.6, zoom - 0.2))}><Minus size={17} /></button>
          <button className="secondary-button" onClick={() => setZoom(1)}>Fit</button>
        </div>
        <div className="network-drawing" style={{ transform: 'scale(' + zoom + ')' }}>
          <svg className="network-links" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">{edges.map((edge) => {
            const a = positions.get(edge.source);
            const b = positions.get(edge.target);
            return a && b && <line key={edge.id} x1={a.x} x2={b.x} y1={a.y} y2={b.y} className={selected === edge.id ? 'selected' : ''} vectorEffect="non-scaling-stroke" />;
          })}</svg>
          {nodes.map((node) => {
            const point = positions.get(node.id)!;
            return <div className="network-node" key={node.id} style={{ left: point.x + '%', top: point.y + '%' }}>
              <span><Crosshair size={16} /></span><small title={node.label}>{node.label}<em>{node.type}</em></small>
            </div>;
          })}
          {edges.map((edge) => {
            const a = positions.get(edge.source);
            const b = positions.get(edge.target);
            if (!a || !b) return null;
            return <button className="edge-button" key={edge.id} aria-label={'Inspect relationship between ' + names.get(edge.source) + ' and ' + names.get(edge.target)} aria-pressed={selected === edge.id}
              style={{ left: (a.x + b.x) / 2 + '%', top: (a.y + b.y) / 2 + '%' }} onClick={() => select(edge.id)}><Link2 size={13} /></button>;
          })}
        </div>
      </div> : <Empty text="Graph topology is unavailable. Campaign-level evidence is shown alongside." />}
    </Panel>
    <Panel title={currentEdge ? 'Selected relationship' : 'Campaign evidence'} action={currentEdge && <button className="text-action" onClick={() => select(undefined)}>Show all</button>}>
      <div className="panel-copy evidence-cards" aria-live="polite">
        {currentEdge && <p><strong>{names.get(currentEdge.source)}</strong> ↔ <strong>{names.get(currentEdge.target)}</strong></p>}
        {shown.map((item) => <article className="evidence-card" key={item.id}>
          <h3>{item.relation}</h3><p>{item.summary}</p><small>Evidence weight {Math.round(item.weight * 100)}%</small>
        </article>)}
        {!shown.length && <p>No evidence is available for {currentEdge ? 'this relationship' : 'this campaign'}.</p>}
      </div>
    </Panel>
  </div>;
}
