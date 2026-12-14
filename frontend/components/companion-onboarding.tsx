'use client';

import { ArrowRight, ArrowUpRight, Check, X } from 'lucide-react';
import { useCallback, useEffect, useId, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { checkLocalDevice, enrolledDeviceIssue, type EnrollmentStatus, type LocalDeviceStatus } from '../lib/member-proof';
import { CompanionDownload } from './companion-download';
import { DeviceSetup } from './device-setup';
import { useResource } from './resources';

const steps = ['Install', 'Enroll', 'Ready'] as const;

export function CompanionWizard({ enrolled, onClose }: { enrolled: boolean; onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const titleId = useId();
  const downloadsId = useId();
  const [step, setStep] = useState(enrolled ? 1 : 0);
  const complete = useCallback(() => setStep(2), []);

  useEffect(() => {
    const element = dialog.current;
    if (!element) return;
    element.showModal();
    return () => element.close();
  }, []);

  useEffect(() => { heading.current?.focus(); }, [step]);

  return createPortal(<dialog ref={dialog} className="companion-wizard" aria-labelledby={titleId} onCancel={(event) => {
    event.preventDefault();
    onClose();
  }}>
    <button type="button" className="icon-button wizard-close" aria-label="Close Companion setup" onClick={onClose}><X size={19} /></button>
    <div className="wizard-phase" aria-label="Companion setup progress">
      <span>{step + 1} of {steps.length} · {steps[step]}</span>
      <div className="wizard-progress" aria-hidden="true">
        {steps.map((label, index) => <span key={label} data-reached={index <= step} />)}
      </div>
    </div>
    <h2 ref={heading} id={titleId} tabIndex={-1}>{step === 0 ? 'Install CyberShield Companion' : step === 1 ? 'Connect this workstation' : 'Your workstation is ready'}</h2>
    {step === 0 && <>
      <p>Download Companion and open it on this workstation.</p>
      <CompanionDownload id={downloadsId} compact />
    </>}
    {step === 1 && <DeviceSetup offerDownload={false} onReady={complete} />}
    {step === 2 && <p className="wizard-success" role="status"><Check size={17} aria-hidden="true" /> You can now submit threat reports.</p>}
    <div className="wizard-actions">
      {step < 2 && <button type="button" className="text-action" onClick={onClose}>Set up later</button>}
      {step === 0 && <button type="button" className="secondary-button" onClick={() => setStep(1)}>I’ve opened Companion <ArrowRight size={16} /></button>}
      {step === 1 && <button type="button" className="secondary-button" onClick={() => setStep(0)}>Back to installation</button>}
      {step === 2 && <button type="button" className="primary-button" onClick={onClose}>Continue to workspace <ArrowRight size={16} /></button>}
    </div>
  </dialog>, document.body);
}

export function useCompanionSetup(username: string | undefined, watchEnrollment: boolean) {
  const key = 'cybershield.companion-prompt.' + username;
  const [override, setOverride] = useState<boolean>();
  const [dismissed] = useState(() => {
    if (!username) return false;
    try { return localStorage.getItem(key) === 'dismissed'; } catch { return false; }
  });
  const { data } = useResource<EnrollmentStatus>(
    username ? 'account/midnight-enrollment' : undefined,
    undefined,
    watchEnrollment ? 5000 : undefined,
  );
  const enrollment = data?.status === 'unavailable' ? undefined : data;

  function close() {
    try { localStorage.setItem(key, 'dismissed'); } catch { /* Keep the dismissal for this session. */ }
    setOverride(false);
  }

  return {
    enrollment,
    isOpen: override ?? (enrollment?.status === 'available' && !dismissed),
    open: () => setOverride(true),
    close,
  };
}

export function CompanionConnection({ enrollment, paused, onSetup }: {
  enrollment: EnrollmentStatus;
  paused: boolean;
  onSetup: () => void;
}) {
  const [device, setDevice] = useState<LocalDeviceStatus | null>();
  useEffect(() => {
    if (paused) return;
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout>;
    async function refresh() {
      try {
        const local = await checkLocalDevice(controller.signal);
        if (!controller.signal.aborted) setDevice(local);
      } catch {
        if (!controller.signal.aborted) setDevice(null);
      } finally {
        if (!controller.signal.aborted) timer = setTimeout(refresh, 5000);
      }
    }
    void refresh();
    return () => { controller.abort(); clearTimeout(timer); };
  }, [paused]);

  const ready = device && enrollment.status === 'enrolled' && !enrolledDeviceIssue(enrollment.commitment, device);
  let status = 'Checking Companion…';
  if (device === null) status = 'Companion not connected';
  if (device) status = ready ? 'Companion connected' : 'Companion setup needed';
  return <div className="report-companion">
    <span className="report-companion-status" data-state={ready ? 'ready' : device === undefined ? 'checking' : 'attention'} role="status">
      <i aria-hidden="true" />{status}
    </span>
    {device !== undefined && !ready &&
      <button type="button" className="text-action" onClick={onSetup}>Companion setup <ArrowUpRight size={15} aria-hidden="true" /></button>}
  </div>;
}
