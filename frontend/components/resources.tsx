'use client';
import { AlertCircle, ArrowLeft, ArrowUpRight, Check, Circle, Crosshair, Fingerprint, Link2, Minus, Plus, Search, ShieldCheck } from 'lucide-react';
import { useEffect, useState, type ReactNode } from 'react';
import { api, message, trackingOptions } from '../lib/api';
import { stages, type Activity, type Campaign, type Indicator, type Receipt, type Submission, type Warning } from '../lib/contracts';
import { WarningTable } from './dashboard';
import { Badge, Empty, ErrorNotice, Loading, Panel, TextAction, dateTime, label } from './ui';

type Open = (view: string) => void;

export function useResource<T>(path: string, token?: string, interval?: number) {
  const [data, setData] = useState<T>();
  const [error, setError] = useState('');
  useEffect(() => {
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout>;
    async function refresh() {
      try {
        const result = await api<T>(path, { ...trackingOptions(token), signal: controller.signal });
        if (!controller.signal.aborted) {
          setData(result);
          setError('');
        }
      } catch (cause) {
        if (!controller.signal.aborted) setError(message(cause));
      } finally {
        if (interval && !controller.signal.aborted) timer = setTimeout(refresh, interval);
      }
    }
    void refresh();
    return () => { controller.abort(); clearTimeout(timer); };
  }, [path, token, interval]);
  return { data, error };
}

function ResourceState({ data, error, children }: { data: unknown; error: string; children: ReactNode }) {
  return <>{error && <ErrorNotice text={error} />}{data ? children : !error && <Loading />}</>;
}
function Back({ open, to, text }: { open: Open; to: string; text: string }) {
  return <button type="button" className="back-link" onClick={() => open(to)}><ArrowLeft size={16} />{text}</button>;
}

export function WarningsView({ open, admin }: { open: Open; admin: boolean }) {
  const { data, error } = useResource<Warning[]>('warnings', undefined, 3000);
  const [severity, setSeverity] = useState('');
  const [sector, setSector] = useState('');
  const [confidence, setConfidence] = useState('');
  const [query, setQuery] = useState('');
  const sectors = [...new Set(data?.map((warning) => warning.sector))];
  const filtered = data?.filter((warning) => (!severity || warning.severity === severity) &&
    (!sector || warning.sector === sector) && (!confidence || warning.confidence === confidence) &&
    warning.title.toLowerCase().includes(query.trim().toLowerCase()));
  return <>
    <header className="page-header"><div><h1>{admin ? 'Created warnings' : 'Warnings'}</h1><p>{admin ? 'Browse warnings published across the consortium.' : 'Review warnings within your authorized scope.'}</p></div></header>
    <Panel title="Warning feed" description={filtered ? filtered.length + ' matching records' : undefined}>
      <div className="filters">
        <label className="search-field"><Search size={16} /><input aria-label="Search warnings" placeholder="Search warnings" value={query} onChange={(event) => setQuery(event.target.value)} /></label>
        <Filter name="Severity" value={severity} onChange={setSeverity} options={['critical', 'high', 'medium', 'low']} />
        <Filter name="Sector" value={sector} onChange={setSector} options={sectors} />
        <Filter name="Confidence" value={confidence} onChange={setConfidence} options={['unverified', 'corroborated', 'validated']} />
      </div>
      <ResourceState data={data} error={error}><WarningTable data={filtered ?? []} open={open} /></ResourceState>
    </Panel>
  </>;
}

function Filter({ name, value, options, onChange }: { name: string; value: string; options: readonly string[]; onChange: (value: string) => void }) {
  return <select className="filter" aria-label={name} value={value} onChange={(event) => onChange(event.target.value)}>
    <option value="">All {name.toLowerCase()}</option>{options.map((option) => <option key={option} value={option}>{label(option)}</option>)}
  </select>;
}

function Verification({ verified, receiptId, open }: { verified?: boolean; receiptId?: string; open: Open }) {
  return <Panel title="Verification" action={<span className="stat-icon teal"><ShieldCheck size={20} /></span>}>
    <div className="panel-copy">
      <dl className="details"><dt>Midnight proof</dt><dd>{verified === undefined ? 'Unavailable' : verified ? 'Verified by service' : 'Verification failed'}</dd>
        <dt>Cardano receipt</dt><dd>{receiptId ? 'Receipt available' : 'Unavailable'}</dd></dl>
      {receiptId && <TextAction onClick={() => open('receipt/' + receiptId)}>Inspect receipt</TextAction>}
    </div>
  </Panel>;
}

export function WarningDetail({ id, open }: { id: string; open: Open }) {
  const { data, error } = useResource<Warning>('warnings/' + encodeURIComponent(id));
  return <>
    <Back open={open} to="warnings" text="Back to warnings" />
    <ResourceState data={data} error={error}>{data && <>
      <header className="page-header"><div><h1>{data.title}</h1><p>{data.sector} · {dateTime(data.issuedAt)}</p></div><div className="badge-set"><Badge value={data.severity} /><Badge value={data.confidence} /></div></header>
      <div className="form-layout">
        <Panel title="Warning details">
          <div className="panel-copy"><p>{data.summary}</p>{data.expiresAt && <p>Expires {dateTime(data.expiresAt)}</p>}
            <h3>Recommended mitigations</h3><ul className="action-list">{data.mitigations.map((item) => <li key={item}>{item}</li>)}</ul>
            <TextAction onClick={() => open('campaign/' + data.campaignId)}>Investigate linked campaign</TextAction>
          </div>
        </Panel>
        <Verification verified={data.proofVerified} receiptId={data.receiptId} open={open} />
      </div>
    </>}</ResourceState>
  </>;
}

function CampaignGraph({ campaign }: { campaign: Campaign }) {
  const [selected, select] = useState<string>();
  const [zoom, setZoom] = useState(1);
  const graph = campaign.graph;
  const nodes = graph?.nodes ?? [];
  const edges = graph?.edges ?? [];
  const positions = new Map(nodes.map((node, index) => {
    const angle = 2 * Math.PI * index / nodes.length - Math.PI / 2;
    return [node.id, { x: 50 + 31 * Math.cos(angle), y: 52 + 34 * Math.sin(angle) }];
  }));
  const chosen = campaign.evidence.find((item) => item.id === selected);
  return <Panel title="Relationship graph" description="Select a relationship to inspect its evidence." action={<Crosshair size={18} />}>
    {nodes.length ? <>
      <div className="network">
        <div className="graph-controls"><button className="icon-button" aria-label="Zoom in" onClick={() => setZoom(Math.min(1.4, zoom + 0.2))}><Plus size={17} /></button>
          <button className="icon-button" aria-label="Zoom out" onClick={() => setZoom(Math.max(0.6, zoom - 0.2))}><Minus size={17} /></button>
          <button className="secondary-button" onClick={() => setZoom(1)}>Fit</button></div>
        <div className="network-drawing" style={{ transform: 'scale(' + zoom + ')' }}>
          <svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">{edges.map((edge) => {
            const a = positions.get(edge.source);
            const b = positions.get(edge.target);
            if (!a || !b) return null;
            return <line key={edge.id} x1={a.x} x2={b.x} y1={a.y} y2={b.y} className={selected === edge.evidenceId ? 'selected' : ''} vectorEffect="non-scaling-stroke" />;
          })}</svg>
          {nodes.map((node) => { const point = positions.get(node.id)!; return <div className="network-node" key={node.id} style={{ left: point.x + '%', top: point.y + '%' }}>
            <span><Crosshair size={16} /></span><small>{node.label}</small>
          </div>; })}
          {edges.map((edge) => {
            const a = positions.get(edge.source);
            const b = positions.get(edge.target);
            if (!a || !b || !edge.evidenceId) return null;
            return <button className="edge-button" key={edge.id} aria-label={'Inspect relationship between ' + (nodes.find((node) => node.id === edge.source)?.label ?? edge.source) + ' and ' + (nodes.find((node) => node.id === edge.target)?.label ?? edge.target)} aria-pressed={selected === edge.evidenceId}
              style={{ left: (a.x + b.x) / 2 + '%', top: (a.y + b.y) / 2 + '%' }} onClick={() => select(edge.evidenceId)}><Link2 size={13} /></button>;
          })}
        </div>
      </div>
      {chosen && <div className="panel-copy evidence-selected" aria-live="polite"><strong>{chosen.relation}</strong><p>{chosen.summary}</p></div>}
    </> : <Empty text="Graph topology is unavailable. Review the campaign evidence below." />}
  </Panel>;
}

export function CampaignDetail({ id, open, token }: { id: string; open: Open; token?: string }) {
  const { data, error } = useResource<Campaign>('campaigns/' + encodeURIComponent(id), token);
  return <>
    <Back open={open} to="dashboard" text="Back to overview" />
    <ResourceState data={data} error={error}>{data && <>
      <header className="page-header"><div><h1>{label(data.name)}</h1><p>{label(data.category)} · {data.sector} · {data.id.toUpperCase()}</p></div><Badge value={data.confidence} /></header>
      <div className="form-layout">
        <CampaignGraph campaign={data} />
        <Panel title="Campaign summary"><div className="panel-copy"><p>{data.summary}</p><dl className="details">
          <dt>Confidence</dt><dd>{Math.round(data.score * 100)}%</dd><dt>First observed</dt><dd>{dateTime(data.firstSeen)}</dd><dt>Last observed</dt><dd>{dateTime(data.lastSeen)}</dd><dt>Indicators</dt><dd>{data.indicators.length}</dd>
        </dl></div></Panel>
      </div>
      <Panel title="Campaign evidence">{data.evidence.length ? <div className="table-wrap"><table><thead><tr><th>Relationship</th><th>Explanation</th><th>Weight</th></tr></thead>
        <tbody>{data.evidence.map((item) => <tr key={item.id}><td>{item.relation}</td><td>{item.summary}</td><td>{Math.round(item.weight * 100)}%</td></tr>)}</tbody></table></div> : <Empty text="Evidence is unavailable for this campaign." />}</Panel>
      <Panel title="Associated indicators">{data.indicators.length ? <IndicatorTable indicators={data.indicators} /> : <Empty text="No indicator summaries are available." />}</Panel>
    </>}</ResourceState>
  </>;
}

export function SubmissionDetail({ id, token, open, admin }: { id: string; token?: string; open: Open; admin: boolean }) {
  const { data, error } = useResource<Submission>('submissions/' + encodeURIComponent(id), token, 1200);
  const index = data ? stages.findIndex((stage) => stage === data.stage) : -1;
  return <>
    <Back open={open} to={admin ? 'submissions' : 'log'} text={admin ? 'Back to submissions' : 'Back to log event'} />
    <header className="page-header"><div><h1>Submission status</h1><p className="mono">{id}</p></div>{data && <Badge value={data.stage} />}</header>
    <ResourceState data={data} error={error}>{data && <div className="form-layout">
      <Panel title="Processing timeline" description={'Received in time window ' + dateTime(data.timeWindow)}>
        <ol className="timeline">{stages.map((stage, step) => <li key={stage} className={step <= index ? 'complete' : ''}>
          {step < index ? <Check size={18} /> : <Circle size={18} />}<span>{label(stage)}</span>{step === index && <small>Current stage</small>}
        </li>)}</ol>
        {data.failureReason && <ErrorNotice text={data.failureReason} />}
        {data.retrying && <p className="panel-copy"><AlertCircle size={16} /> The service is retrying this step.</p>}
        {data.campaignId && <div className="panel-copy"><TextAction onClick={() => open('campaign/' + data.campaignId)}>Inspect linked campaign</TextAction></div>}
      </Panel>
      <Verification verified={data.proofVerified} receiptId={data.receiptId} open={open} />
    </div>}</ResourceState>
  </>;
}

export function ReceiptDetail({ id, token, open }: { id: string; token?: string; open: Open }) {
  const { data, error } = useResource<Receipt>('receipts/' + encodeURIComponent(id), token);
  const explorer = data && !data.demo && /^[a-f\d]{64}$/i.test(data.txHash) ? 'https://preprod.cardanoscan.io/transaction/' + data.txHash : undefined;
  return <>
    <Back open={open} to="dashboard" text="Back to overview" />
    <header className="page-header"><div><h1>Cardano receipt</h1><p>Commitment and transaction reference</p></div></header>
    <ResourceState data={data} error={error}>{data && <Panel title="Anchoring record" action={<span className="stat-icon teal"><Fingerprint size={20} /></span>}>
      <div className="panel-copy"><dl className="details"><dt>Network</dt><dd>Cardano Preprod {data.demo ? 'simulation' : ''}</dd>
        <dt>Transaction hash</dt><dd><code>{data.txHash}</code></dd><dt>Commitment</dt><dd><code>{data.commitment}</code></dd>
        <dt>Time window</dt><dd>{dateTime(data.timeWindow)}</dd></dl>
        {explorer ? <a href={explorer} className="text-action" target="_blank" rel="noopener noreferrer">Open in Cardanoscan <ArrowUpRight size={15} /></a>
          : <p className="small-muted">A live explorer reference is unavailable for this receipt.</p>}
      </div>
    </Panel>}</ResourceState>
  </>;
}

function IndicatorTable({ indicators, open }: { indicators: Indicator[]; open?: Open }) {
  if (!indicators.length) return <Empty text="No indicators match these filters." />;
  return <div className="table-wrap"><table><thead><tr><th>Observable / hash</th><th>Type</th><th>Category</th><th>Confidence</th><th>Corroboration</th>{open && <th>Campaign</th>}</tr></thead>
    <tbody>{indicators.map((item) => <tr key={item.hash + item.detectedAt}><td><code>{item.value}</code><small className="hash-line" title={item.hash}>{item.hash}</small></td><td>{label(item.type)}</td><td>{label(item.category)}</td><td><Badge value={item.confidence} /></td><td>{item.corroboration}</td>
    {open && <td>{item.campaignId ? <TextAction onClick={() => open('campaign/' + item.campaignId)}>Investigate</TextAction> : 'Unavailable'}</td>}</tr>)}</tbody></table></div>;
}

export function IndicatorsView({ open }: { open: Open }) {
  const { data, error } = useResource<Indicator[]>('threats/feed');
  const [query, setQuery] = useState('');
  const [type, setType] = useState('');
  const [category, setCategory] = useState('');
  const [confidence, setConfidence] = useState('');
  const [sector, setSector] = useState('');
  const [since, setSince] = useState('');
  const filtered = data?.filter((item) => (!type || item.type === type) && (!category || item.category === category) &&
    (!confidence || item.confidence === confidence) && (!sector || item.sector === sector) && (!since || item.detectedAt.slice(0, 10) >= since) &&
    (item.value.toLowerCase().includes(query.trim().toLowerCase()) || item.hash.includes(query.trim().toLowerCase())));
  const unique = (key: 'category' | 'type' | 'sector') => [...new Set((data ?? []).flatMap((item) => item[key] ?? []))];
  return <>
    <header className="page-header"><div><h1>Indicators</h1><p>Search sanitized observables and pivot to related campaigns.</p></div></header>
    <Panel title="Indicator feed"><div className="filters">
      <label className="search-field"><Search size={16} /><input aria-label="Search indicators" placeholder="Search value or hash" value={query} onChange={(event) => setQuery(event.target.value)} /></label>
      <Filter name="Type" value={type} onChange={setType} options={unique('type')} /><Filter name="Category" value={category} onChange={setCategory} options={unique('category')} />
      <Filter name="Confidence" value={confidence} onChange={setConfidence} options={['unverified', 'corroborated', 'validated']} />
      <Filter name="Sector" value={sector} onChange={setSector} options={unique('sector')} />
      <input className="filter" aria-label="Observed on or after" type="date" value={since} onChange={(event) => setSince(event.target.value)} />
    </div><ResourceState data={data} error={error}><IndicatorTable indicators={filtered ?? []} open={open} /></ResourceState></Panel>
  </>;
}

export function SubmissionMonitor({ open }: { open: Open }) {
  const { data, error } = useResource<Submission[]>('admin/submissions', undefined, 2000);
  const [filter, setFilter] = useState('');
  const matching = data?.filter((item) => !filter || item.stage === filter);
  return <>
    <header className="page-header"><div><h1>Submissions</h1><p>Monitor anonymous processing records across the consortium.</p></div></header>
    <Panel title="Submission monitor" action={<Filter name="Stage" value={filter} onChange={setFilter} options={[...stages, 'REJECTED']} />}>
      <ResourceState data={data} error={error}>{matching?.length ? <div className="table-wrap"><table><thead><tr><th>Submission</th><th>Stage</th><th>Time window</th><th /></tr></thead>
        <tbody>{matching.map((item) => <tr key={item.id}><td><code>{item.id}</code></td><td><Badge value={item.stage} /></td><td>{dateTime(item.timeWindow)}</td><td><TextAction onClick={() => open('submission/' + item.id)}>View status</TextAction></td></tr>)}</tbody></table></div> : <Empty text="No submissions match this view." />}</ResourceState>
    </Panel>
  </>;
}

export function ActivityView({ open }: { open: Open }) {
  const { data, error } = useResource<Activity[]>('admin/activity', undefined, 3000);
  const [kind, setKind] = useState('');
  const [since, setSince] = useState('');
  const matching = data?.filter((item) => (!kind || item.kind === kind) && (!since || item.at.slice(0, 10) >= since));
  return <>
    <header className="page-header"><div><h1>Consortium activity</h1><p>Review service-projected activity and warning publication records.</p></div></header>
    <Panel title="Activity log"><div className="filters"><Filter name="Event type" value={kind} onChange={setKind} options={['Account', 'Submission', 'Warning']} />
      <input className="filter" aria-label="Activity on or after" type="date" value={since} onChange={(event) => setSince(event.target.value)} /></div>
      <ResourceState data={data} error={error}>{matching?.length ? <div className="table-wrap"><table><thead><tr><th>Event type</th><th>Activity</th><th>Time</th><th /></tr></thead><tbody>
        {matching.map((item) => <tr key={item.id}><td><Badge value={item.kind} /></td><td>{label(item.description)}</td><td>{dateTime(item.at)}</td>
          <td>{item.reference && <TextAction onClick={() => open(item.kind.toLowerCase() + '/' + item.reference)}>View record</TextAction>}</td></tr>)}
      </tbody></table></div> : <Empty text="No activity matches these filters." />}</ResourceState>
    </Panel>
  </>;
}
