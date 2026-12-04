import { afterEach, describe, expect, it, vi } from 'vitest';
import { App } from 'obsidian-test-mocks/obsidian';
import TaskFieldLabelsPlugin from '../src/main';
import { DEFAULT_SETTINGS, displayFor, normalizeSettings } from '../src/options';
import { LABELS, cleanLabel, fieldLabel } from '../src/fields';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { bindPro, isPro, resetPro } from '../src/pro';
import { FieldAdapter, LabelsRenderChild } from '../src/adapter';
import { makeRow } from './scenarios';
import manifest from '../manifest.json';
afterEach(() => resetPro());
describe('settings and Pro', () => {
	it('loads default settings in a vault', async () => { const app=App.createConfigured__({ files:{ 'a.md':'# Plan' } }); const p=new TaskFieldLabelsPlugin(app as never,manifest as never); await p.loadSettings(); expect(p.settings).toEqual(DEFAULT_SETTINGS); expect(isPro()).toBe(false); });
	it('repairs malformed saved values', () => { expect(normalizeSettings(5)).toEqual(DEFAULT_SETTINGS); expect(normalizeSettings({ labels:{ due:[] }, presets:{ bad:3 }, compact:'yes' })).toEqual(DEFAULT_SETTINGS); });
	it('uses the longest folder boundary', () => { const s=normalizeSettings({ folderRules:'Work|off\nWork/Reports|Team', presets:{ Team:{ labels:{ due:'Deadline' },compact:true } } }); expect(displayFor(s,true,'Work/Reports/Plan.md')).toEqual(s.presets.Team); expect(displayFor(s,true,'Work/a.md')).toBe(null); expect(displayFor(s,false,'Work/a.md')).toEqual({labels:LABELS,compact:false}); });
	it('stores a preset only with Pro', () => { const p=new TaskFieldLabelsPlugin(App.createConfigured__() as never,manifest as never); vi.spyOn(p,'saveData').mockResolvedValue(); p.settings.presetName='Team'; p.savePreset(); expect(p.settings.presets).toEqual({}); bindPro({isPro:()=>true,onChange:()=>()=>{}} as never); p.settings.labels.due='Deadline'; p.savePreset(); expect(p.settings.presets.Team?.labels.due).toBe('Deadline'); p.settings.labels.due='Due'; expect(p.settings.presets.Team?.labels.due).toBe('Deadline'); });
	it('drops Pro effects when sponsorship ends', () => { let pro=true; const callbacks=new Set<()=>void>(); bindPro({isPro:()=>pro,onChange:(fn:()=>void)=>{callbacks.add(fn); return ()=>callbacks.delete(fn);}} as never); const s=normalizeSettings({labels:{due:'Deadline'},compact:true}); expect(displayFor(s,isPro(),'a.md')?.labels.due).toBe('Deadline'); pro=false; for(const fn of callbacks) fn(); expect(displayFor(s,isPro(),'a.md')).toEqual({labels:LABELS,compact:false}); });
});
describe('cleanup', () => {
	it('unloads the render child and removes the observer', () => { const root=document.createElement('div'); const row=makeRow({field:'due',text:'📅 2026-10-15'}); root.append(row.row); const done=vi.fn(); const child=new LabelsRenderChild(root,()=>({labels:LABELS,compact:true}),done); child.load(); expect(row.inner.textContent).toBe('Due: 2026-10-15'); child.unload(); expect(row.inner.textContent).toBe('📅 2026-10-15'); expect(child.adapter.observing).toBe(false); expect(done).toHaveBeenCalledTimes(1); expect(row.outer.classList.contains('task-field-labels-compact')).toBe(false); });
	it('releases removed nodes and learns a new date', () => { const root=document.createElement('div'); const row=makeRow({field:'due',text:'📅 2026-10-15'}); root.append(row.row); const a=new FieldAdapter(root,()=>({labels:LABELS,compact:false})); a.refresh(); row.inner.firstChild!.textContent='📅 2026-10-16'; a.scan(); expect(row.inner.textContent).toBe('Due: 2026-10-16'); row.row.remove(); a.scan(); expect(a.count).toBe(0); a.dispose(); });
	it('restarts after disable with late rows', async () => { const root=document.createElement('div'); let on=true; const a=new FieldAdapter(root,()=>on ? {labels:LABELS,compact:false}:null); a.refresh(); on=false; a.refresh(); const row=makeRow({field:'due',text:'📅 2026-10-15'}); root.append(row.row); expect(a.count).toBe(0); on=true; a.refresh(); expect(row.inner.textContent).toBe('Due: 2026-10-15'); a.dispose(); });
});
describe('review defects', () => {
	it('leaves priority alone in Tasks short mode', () => { const root=document.createElement('div'); const ul=document.createElement('ul'); ul.className='contains-task-list plugin-tasks-query-result tasks-layout-short-mode'; root.append(ul); const row=makeRow({field:'priority',text:'⏫'}); ul.append(row.row); const a=new FieldAdapter(root,()=>({labels:LABELS,compact:false})); a.refresh(); expect(row.inner.textContent).toBe('⏫'); expect(a.count).toBe(0); a.dispose(); });
	it('keeps the selected preset when the preset limit is full', () => { const p=new TaskFieldLabelsPlugin(App.createConfigured__() as never,manifest as never); vi.spyOn(p,'saveData').mockResolvedValue(); bindPro({isPro:()=>true,onChange:()=>()=>{}} as never); for(let i=0;i<30;i++){ p.settings.presetName='P'+i; p.savePreset(); } expect(Object.keys(p.settings.presets)).toHaveLength(30); p.settings.selectedPreset='P3'; p.settings.presetName='Extra'; expect(p.savePreset()).toBe(false); expect(p.settings.selectedPreset).toBe('P3'); expect(p.settings.presets.Extra).toBeUndefined(); p.settings.presetName='P5'; expect(p.savePreset()).toBe(true); expect(p.settings.selectedPreset).toBe('P5'); });
	it('compact layout adds no field margin', () => { const css=readFileSync(resolve(__dirname,'../styles.css'),'utf8').split("/* NoteMods What's new tab and settings card */")[0]; expect(css).not.toMatch(/margin[-a-z]*\s*:/); expect(css).toMatch(/font-size:\s*0\.9em/); });
	it('rejects empty, reserved, and long label values', () => { expect(cleanLabel('',LABELS.due)).toBe('Due'); expect(cleanLabel('x'.repeat(41),LABELS.due)).toBe('Due'); expect(cleanLabel(' Dead   line ',LABELS.due)).toBe('Dead line'); const p=new TaskFieldLabelsPlugin(App.createConfigured__() as never,manifest as never); vi.spyOn(p,'saveData').mockResolvedValue(); bindPro({isPro:()=>true,onChange:()=>()=>{}} as never); p.settings.presetName='off'; p.savePreset(); p.settings.presetName=' '; p.savePreset(); expect(p.settings.presets).toEqual({}); });
	it('uses the current display for an unknown preset rule', () => { const s=normalizeSettings({ labels:{ due:'Deadline' }, folderRules:'Work|Missing' }); expect(displayFor(s,true,'Work/a.md')?.labels.due).toBe('Deadline'); expect(displayFor(s,true,'Workshop/a.md')?.labels.due).toBe('Deadline'); });
	it('selects a preset name that contains a bar', () => { const s=normalizeSettings({ folderRules:'Reports|Work|Home', presets:{ Work:{ labels:{ due:'Work due' } }, 'Work|Home':{ labels:{ due:'Home due' } } } }); expect(displayFor(s,true,'Reports/a.md')?.labels.due).toBe('Home due'); });
});
describe('edge-case hardening', () => {
	it('handles Windows paths, repeated slashes, CRLF, and UTF-8 BOM in folder rules and paths', () => {
		const s = normalizeSettings({
			folderRules: '\uFEFFWork\\\\Reports|Team\r\n/Archive//Old/|off\r\n',
			presets: { Team: { labels: { due: 'Deadline' }, compact: true } },
		});
		expect(displayFor(s, true, 'Work\\Reports\\Plan.md')).toEqual(s.presets.Team);
		expect(displayFor(s, true, '/Work//Reports/Plan.md')).toEqual(s.presets.Team);
		expect(displayFor(s, true, '\uFEFFArchive\\Old\\Note.md')).toBe(null);
	});
	it('guards fieldLabel and cleanLabel against null, non-string, and UTF-8 BOM inputs', () => {
		expect(fieldLabel('due', null as never)).toBe(null);
		expect(fieldLabel(null as never, '📅 2026-10-15')).toBe(null);
		expect(fieldLabel('due', '\uFEFF📅 2026-10-15')).toBe('Due: 2026-10-15');
		expect(fieldLabel('due', '📅 2026-10-15', undefined as never)).toBe('Due: 2026-10-15');
		expect(cleanLabel('\uFEFF Deadline ', 'Due')).toBe('Deadline');
		expect(cleanLabel(null, undefined as never)).toBe('');
		expect(displayFor(null as never, true, 'Work/a.md')).toBe(null);
		expect(displayFor(normalizeSettings({ folderRules: 'Work|off' }), true, null as never)).toEqual({ labels: LABELS, compact: false });
	});
	it('rejects reserved off preset name in normalizeSettings and counts MAX_PRESETS over valid entries', () => {
		const rawPresets: Record<string, unknown> = { off: { labels: { due: 'Bad' }, compact: true }, '': { labels: { due: 'Bad' } } };
		for (let i = 0; i < 30; i++) rawPresets['P' + i] = { labels: { due: 'D' + i }, compact: false };
		const s = normalizeSettings({ presets: rawPresets });
		expect(s.presets.off).toBeUndefined();
		expect(Object.keys(s.presets)).toHaveLength(30);
	});
	it('keeps render child unload idempotent and clears plugin state on onunload', () => {
		const root = document.createElement('div');
		const done = vi.fn();
		const child = new LabelsRenderChild(root, () => ({ labels: LABELS, compact: false }), done);
		child.load();
		child.unload();
		child.unload();
		expect(done).toHaveBeenCalledTimes(1);
		const p = new TaskFieldLabelsPlugin(App.createConfigured__() as never, manifest as never);
		const child2 = p.createChild(root, () => 'a.md');
		p.onunload();
		expect(p.renders.size).toBe(0);
		expect(p.pro).toBe(null);
		expect(child2.adapter.observing).toBe(false);
	});
});
