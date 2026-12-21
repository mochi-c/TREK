import { useId, useRef, useState, type ReactNode } from 'react';
import { Banknote, Check, ImagePlus, Link2Off, MapPin, NotebookPen, ShoppingBag, Trash2, Users } from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import type { ShoppingAssociation, ShoppingItem, ShoppingItemWrite, ShoppingList, ShoppingListWrite } from '@trek/shared';
import { DialogShell, DialogHeader, DialogFooter, DialogButton, DialogSection, FooterSpacer, DialogTile, NEUTRAL_TINT, fs, type HeaderTitleInput } from '../shared/DialogShell';
import { INPUT, LABEL, PillSelect, TEXTAREA } from '../shared/dialogParts';
import { LinkedRecordAction, LinkedRecordRow } from '../shared/LinkedRecordRow';
import { NumericInput } from '../shared/NumericInput';
import CustomSelect from '../shared/CustomSelect';
import MSheet from '../../mobile/components/MSheet';
import { AddFieldButton, FIELD_CLS, FIELD_AREA_CLS, FORM_LABEL_CLS, FORM_PAIR_CLS, FormSheetHeader, FormSheetBody, FormSheetFooter, FormSheetSection } from '../../mobile/screens/trip/sheets/PlSheetChrome';
import { associationKey, shoppingInputMinor } from './shoppingModel';
import { useShoppingText, type ShoppingActions } from './useShopping';
import { ShoppingPhoto } from './ShoppingPhoto';
import { ShoppingLinkPicker } from './ShoppingLinkPicker';
import { shoppingCategoryMeta, SHOPPING_FORM_GROUP } from './shoppingAppearance';
import { ShoppingBuyerPicker } from './ShoppingBuyers';
import { ShoppingCostsSection } from './ShoppingCostsSection';

export const shoppingCategories = ['supermarket', 'drinks', 'drugstore', 'bakery', 'other'] as const;
export const shoppingButton = 'inline-flex items-center justify-center gap-1.5 rounded-[10px] bg-accent px-3 py-2 text-body font-medium text-accent-text disabled:opacity-50';
export const mobileShoppingButton = 'inline-flex min-h-11 items-center justify-center gap-1.5 rounded-full bg-m-act px-4 py-2 text-control font-semibold text-m-actfg disabled:opacity-50';

export function ShoppingEditorFrame({ mobile, title, titleInput, pills, headerCategory, close, save, remove, busy, saveDisabled = false, state, children }: {
  mobile: boolean; title: string; close: () => void; save: () => void; remove?: () => void;
  busy: boolean; saveDisabled?: boolean; state: unknown; children: ReactNode;
  titleInput?: HeaderTitleInput; pills?: ReactNode; headerCategory?: string;
}) {
  const id = useId();
  const { text, t } = useShoppingText();
  const meta = headerCategory ? shoppingCategoryMeta(headerCategory) : undefined;
  const HeaderIcon = meta?.Icon ?? ShoppingBag;
  if (mobile) return <MSheet open onClose={close} variant="bottom" form ariaLabel={title} discardGuard={state}>
    <FormSheetHeader icon={ShoppingBag} title={title} onClose={close} closeLabel={text('close')} closeDisabled={busy} />
    <FormSheetBody><div className="flex flex-col gap-4">{children}</div></FormSheetBody>
    <FormSheetFooter onDelete={remove} deleteLabel={text('delete')} onCancel={close} cancelLabel={text('cancel')}
      onSubmit={save} submitLabel={t('common.save')} submitDisabled={busy || saveDisabled} cancelDisabled={busy} />
  </MSheet>;
  return <DialogShell labelledBy={id} onClose={close} width="editor" front discardGuard={state}
    header={<DialogHeader labelId={id} tint={meta ? `color-mix(in srgb, ${meta.color} 10%, transparent)` : NEUTRAL_TINT} eyebrow={titleInput ? title : undefined} title={titleInput ? undefined : title}
      titleInput={titleInput} pills={pills} tile={<DialogTile><HeaderIcon size={20} strokeWidth={1.9} style={meta ? { color: meta.color } : undefined} /></DialogTile>} onClose={close} />}
    footer={<DialogFooter>{remove && <DialogButton variant="danger" onClick={remove} disabled={busy}><Trash2 size={15} />{text('delete')}</DialogButton>}
      <FooterSpacer /><DialogButton onClick={close} disabled={busy}>{text('cancel')}</DialogButton>
      <DialogButton variant="primary" onClick={save} disabled={busy || saveDisabled}>{t('common.save')}</DialogButton></DialogFooter>}
    onSubmit={e => { e.preventDefault(); save(); }}>{children}</DialogShell>;
}

export function ShoppingListEditor({ shopping, list, mobile = false, close, onSaved }: {
  shopping: ShoppingActions; list: ShoppingList | null; mobile?: boolean; close: () => void; onSaved?: (list: ShoppingList) => void;
}) {
  const { text } = useShoppingText();
  const [form, setForm] = useState<ShoppingListWrite>({ name: list?.name ?? '', description: list?.description ?? '' });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const run = async (fn: () => Promise<unknown>) => {
    setBusy(true); setError('');
    try { await fn(); close(); } catch (e) { setError(e instanceof Error ? e.message : text('error')); } finally { setBusy(false); }
  };
  const input = mobile ? FIELD_CLS : INPUT;
  const label = mobile ? FORM_LABEL_CLS : LABEL;
  return <ShoppingEditorFrame mobile={mobile} title={text(list ? 'editList' : 'newList')} close={close} state={form} busy={busy}
    titleInput={{ value: form.name, onChange: name => setForm({ ...form, name }), label: text('listName'), placeholder: text('listExample'), required: true, maxLength: 200, autoFocus: true }}
    saveDisabled={!form.name.trim()}
    save={() => { if (form.name.trim()) void run(async () => { const saved = await shopping.saveList(list?.id ?? null, form); onSaved?.(saved); }); }}
    remove={list ? () => { if (window.confirm(text('confirmList', { name: list.name }))) void run(() => shopping.removeList(list.id)); } : undefined}>
    {error && <p role="alert" className="text-danger">{error}</p>}
    {mobile && <ShoppingEditorSection mobile label={text('listName')} icon={ShoppingBag} untitled>
      <label className={label}>{text('listName')}<input className={input} value={form.name} maxLength={200} required autoFocus onChange={e => setForm({ ...form, name: e.target.value })} /></label>
    </ShoppingEditorSection>}
    <ShoppingEditorSection mobile={mobile} label={text('description')} icon={NotebookPen}>
      <textarea aria-label={text('description')} className={mobile ? FIELD_AREA_CLS : TEXTAREA} rows={3} maxLength={2000} value={form.description} onChange={e => setForm({ ...form, description: e.target.value })} />
    </ShoppingEditorSection>
  </ShoppingEditorFrame>;
}

function ShoppingEditorSection({ mobile, label, icon, children, action, untitled = false }: {
  mobile: boolean; label: string; icon: LucideIcon; children: ReactNode; action?: ReactNode; untitled?: boolean;
}) {
  return mobile ? <FormSheetSection title={untitled ? undefined : label}>{children}</FormSheetSection>
    : <DialogSection icon={icon} label={label} className={SHOPPING_FORM_GROUP} action={action}>{children}</DialogSection>;
}

function ShoppingLinksField({ shopping, links, onChange, mobile, busy }: {
  shopping: ShoppingActions; links: ShoppingAssociation[]; onChange: (links: ShoppingAssociation[]) => void;
  mobile: boolean; busy: boolean;
}) {
  const { text } = useShoppingText();
  const body = <>
    <div className="mb-2 flex flex-col gap-[6px]">
      {links.map(link => {
        const key = associationKey(link);
        const target = shopping.targets.find(target => associationKey(target) === key);
        if (!target) return null;
        return <LinkedRecordRow key={key} name={target.name} icon={<MapPin size={mobile ? 15 : 14} />}
          mobile={mobile} whiteButtons>
          <LinkedRecordAction label={`${text('removeAssociation')} ${target.name}`} icon={<Link2Off size={mobile ? 14 : 13} />}
            mobile={mobile} whiteButtons customTooltips={!mobile} disabled={busy}
            onClick={() => onChange(links.filter(association => associationKey(association) !== key))} />
        </LinkedRecordRow>;
      })}
    </div>
    <ShoppingLinkPicker mobile={mobile} disabled={busy}
      options={shopping.targets.filter(target => !links.some(link => associationKey(link) === associationKey(target))).map(target => ({
        value: associationKey(target), label: target.name, icon: <MapPin size={13} />,
      }))}
      onChange={value => {
        const target = shopping.targets.find(target => associationKey(target) === String(value));
        if (target && !links.some(link => associationKey(link) === String(value))) onChange([...links, { place_id: target.place_id }]);
      }} />
    {!shopping.targets.length && <p className="text-caption">{text('noPlaces')}</p>}
  </>;
  return <section aria-label={text('associations')}>
    <ShoppingEditorSection mobile={mobile} label={text('associations')} icon={MapPin}>{body}</ShoppingEditorSection>
  </section>;
}

export function ShoppingItemLinksEditor({ shopping, item, mobile, close }: {
  shopping: ShoppingActions; item: ShoppingItem; mobile: boolean; close: () => void;
}) {
  const { text } = useShoppingText();
  const [links, setLinks] = useState(item.associations);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  return <ShoppingEditorFrame mobile={mobile} title={text('associations')} headerCategory={item.category}
    titleInput={{ value: item.name, onChange: () => {}, label: text('itemName'), readOnly: true }}
    close={close} busy={busy} state={links} save={() => {
      if (busy) return;
      setBusy(true); setError('');
      void shopping.saveItem(item.list_id, item.id, { associations: links }).then(close)
        .catch((error: unknown) => setError(error instanceof Error ? error.message : text('error')))
        .finally(() => setBusy(false));
    }}>
    {error && <p role="alert" className="text-danger">{error}</p>}
    <ShoppingLinksField shopping={shopping} links={links} onChange={setLinks} mobile={mobile} busy={busy} />
  </ShoppingEditorFrame>;
}

export function ShoppingItemEditor({ shopping, tripId, list, item, mobile = false, initialLinks = [], initialName = '', close }: {
  shopping: ShoppingActions; tripId: number; list: ShoppingList; item: ShoppingItem | null;
  mobile?: boolean; initialLinks?: ShoppingAssociation[]; initialName?: string; close: () => void;
}) {
  const { text, t } = useShoppingText();
  const [form, setForm] = useState<ShoppingItemWrite>({
    name: item?.name ?? initialName, category: item?.category ?? 'other', description: item?.description ?? '', quantity: item?.quantity ?? 1,
    expected_price: item?.expected_price ?? null, purchased: item?.purchased ?? false, associations: item?.associations ?? initialLinks,
    buyer_ids: item ? item.buyer_ids : shopping.defaultBuyerIds,
  });
  const [saved, setSaved] = useState(item);
  const [listId, setListId] = useState(list.id);
  const selectedList = shopping.lists.find(list => list.id === listId) ?? list;
  const [quantityInput, setQuantityInput] = useState(String(item?.quantity ?? 1));
  const [priceInput, setPriceInput] = useState(item?.expected_price == null ? '' : String(item.expected_price));
  const digits = new Intl.NumberFormat('en', { style: 'currency', currency: selectedList.currency }).resolvedOptions().maximumFractionDigits;
  const scale = 10 ** digits;
  const quantity = Number(quantityInput);
  const quantityValid = /^\d+$/.test(quantityInput) && Number.isInteger(quantity) && quantity >= 1 && quantity <= 9999;
  const priceMinor = shoppingInputMinor(priceInput, scale);
  const priceValid = priceMinor === null || (Number.isSafeInteger(priceMinor) && priceMinor <= 100000000 * scale);
  const [files, setFiles] = useState<File[]>([]);
  const photoInput = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const input = mobile ? FIELD_CLS : INPUT;
  const label = mobile ? FORM_LABEL_CLS : LABEL;
  const save = async (finish = true) => {
    if (!form.name.trim() || !form.buyer_ids.length || !quantityValid || !priceValid || busy) return;
    setBusy(true); setError('');
    try {
      // Keep the saved id if an upload fails, so retry never duplicates the item.
      let result = await shopping.saveItem(selectedList.id, saved?.id ?? null, {
        ...form, quantity, expected_price: priceMinor === null ? null : priceMinor / scale,
      });
      setSaved(result);
      for (const file of files) {
        result = await shopping.uploadPhoto(result.id, file);
        setSaved(result);
        setFiles(prev => prev.filter(f => f !== file));
      }
      if (finish) close();
      return result;
    } catch (e) { setError(e instanceof Error ? e.message : text('error')); } finally { setBusy(false); }
  };
  const remove = saved ? async () => {
    if (!window.confirm(text('confirmItem', { name: saved.name }))) return;
    setBusy(true);
    try { await shopping.removeItem(saved.id); close(); } catch (e) { setError(e instanceof Error ? e.message : text('error')); } finally { setBusy(false); }
  } : undefined;
  return <ShoppingEditorFrame mobile={mobile} title={text(item ? 'editItem' : 'addItem')} close={close} save={() => void save()}
    headerCategory={form.category ?? 'other'}
    titleInput={{ value: form.name ?? '', onChange: name => setForm({ ...form, name }), label: text('itemName'), placeholder: text('itemExample'), required: true, maxLength: 200, autoFocus: true }}
    pills={<PillSelect label={t('shopping.category')} value={form.category ?? 'other'}
      options={shoppingCategories.map(value => {
        const meta = shoppingCategoryMeta(value); const Icon = meta.Icon;
        return { value, label: t(`shopping.cat.${value}`), icon: <Icon size={14} style={{ color: meta.color }} /> };
      })} onChange={category => setForm({ ...form, category })} />}
    remove={remove ? () => void remove() : undefined} busy={busy} saveDisabled={!form.name.trim() || !form.buyer_ids.length || !quantityValid || !priceValid}
    state={{ ...form, quantityInput, priceInput, listId, files: files.map(f => f.name) }}>
    {(error || !quantityValid || !priceValid) && <p role="alert" className="text-danger">{error ||
      (!quantityValid ? text('purchaseQuantityInvalid') : text('purchasePriceInvalid', { digits }))}</p>}
    <ShoppingEditorSection mobile={mobile} label={t('costs.amount')} icon={Banknote} untitled>
    <div className="flex flex-col gap-3">
    {mobile && <label className={label}>{text('itemName')}<input className={input} value={form.name} required maxLength={200} placeholder={text('itemExample')} autoFocus onChange={e => setForm({ ...form, name: e.target.value })} /></label>}
    {!item && <label className={label}>{text('lists')}<CustomSelect value={selectedList.id} ariaLabel={text('lists')} disabled={busy || !!saved} size={mobile ? 'sm' : 'md'}
      options={shopping.lists.map(list => ({ value: list.id, label: list.name, icon: <ShoppingBag size={13} /> }))}
      onChange={value => setListId(Number(value))} /></label>}
    {mobile && <label className={label}>{t('shopping.category')}<CustomSelect value={form.category ?? 'other'} ariaLabel={t('shopping.category')} size="sm"
      options={shoppingCategories.map(value => { const meta = shoppingCategoryMeta(value); const Icon = meta.Icon;
        return { value, label: t(`shopping.cat.${value}`), icon: <Icon size={14} style={{ color: meta.color }} /> };
      })} onChange={value => setForm({ ...form, category: value as ShoppingItemWrite['category'] })} /></label>}
    <div className={mobile ? FORM_PAIR_CLS : 'grid grid-cols-2 items-end gap-3'}>
      <div className="flex min-w-0 items-end gap-3">
        <label className={`${label} min-w-0 flex-1`}>{text('quantity')}<NumericInput className={input} sanitize={false} aria-invalid={!quantityValid} disabled={busy}
          min={1} max={9999} value={quantityInput} onValueChange={setQuantityInput} /></label>
        <label className={`flex min-h-11 shrink-0 select-none items-center gap-2.5 whitespace-nowrap ${busy ? 'cursor-default opacity-50' : 'cursor-pointer'} ${mobile ? 'text-control text-m-ink' : 'mb-[5px] text-content'}`} style={mobile ? undefined : fs(13, 'body')}>
          <input type="checkbox" className="peer sr-only" checked={form.purchased} disabled={busy}
            onChange={e => { const purchased = e.target.checked; setForm(previous => ({ ...previous, purchased })); }} />
          <span aria-hidden className={`grid shrink-0 place-items-center peer-focus-visible:ring-2 peer-focus-visible:ring-offset-2 ${mobile
            ? `size-[22px] rounded-[7px] border-[1.5px] peer-focus-visible:ring-m-act ${form.purchased ? 'border-m-act bg-m-act text-m-actfg' : 'border-[color:var(--m-checkbr)]'}`
            : `size-[18px] rounded-[5px] border peer-focus-visible:ring-accent ${form.purchased ? 'border-accent bg-accent text-accent-text' : 'border-edge'}`}`}>
            {form.purchased && <Check size={12} strokeWidth={3} />}
          </span>
          {text('purchased')}
        </label>
      </div>
      <label className={label}>{text('unitPrice')} · {selectedList.currency}<NumericInput className={input} sanitize={false} aria-invalid={!priceValid} disabled={busy}
        mode="decimal" min={0} max={100000000} step={1 / scale} value={priceInput} onValueChange={setPriceInput} /></label>
    </div>
    </div>
    </ShoppingEditorSection>
    <ShoppingEditorSection mobile={mobile} label={`${text('buyers')} *`} icon={Users}>
      <ShoppingBuyerPicker buyers={shopping.buyers.filter(buyer => buyer.current || item?.buyer_ids.includes(buyer.id))}
        selected={form.buyer_ids} onChange={buyer_ids => setForm(previous => ({ ...previous, buyer_ids }))} mobile={mobile} busy={busy} />
    </ShoppingEditorSection>
    <ShoppingLinksField shopping={shopping} links={form.associations} mobile={mobile} busy={busy}
      onChange={associations => setForm(previous => ({ ...previous, associations }))} />
    <ShoppingCostsSection tripId={tripId} shopping={shopping} item={saved} list={selectedList} mobile={mobile} busy={busy} framed
      createDisabled={!form.name.trim() || !form.buyer_ids.length || !quantityValid || !priceValid}
      prepareCreate={() => save(false)} />
    <div className={mobile ? 'flex flex-col gap-4' : 'grid grid-cols-2 gap-3'}>
    <ShoppingEditorSection mobile={mobile} label={text('description')} icon={NotebookPen}>
      <textarea aria-label={text('description')} placeholder={text('itemNotes')} className={mobile ? FIELD_AREA_CLS : TEXTAREA} rows={3} maxLength={2000} value={form.description} onChange={e => setForm({ ...form, description: e.target.value })} />
    </ShoppingEditorSection>
    <ShoppingEditorSection mobile={mobile} label={text('photos')} icon={ImagePlus}
      action={mobile ? undefined : <button type="button" disabled={busy} onClick={() => photoInput.current?.click()}
        className="inline-flex items-center gap-1 rounded-full bg-surface-tertiary px-2.5 py-1 font-semibold text-content-muted hover:text-content disabled:opacity-50"
        style={fs(11.5)}><ImagePlus size={12} />{text('addPhoto')}</button>}>
      <div className="flex flex-wrap gap-2">
        {saved?.photos.map((photo, i) => <div key={photo.id}>
          <ShoppingPhoto tripId={tripId} itemId={saved.id} photo={photo} name={form.name} />
          <button type="button" disabled={busy} className="min-h-11 text-caption text-danger" onClick={() => { void (async () => {
            setBusy(true);
            try { const updated = await shopping.removePhoto(saved.id, photo.id); setSaved(updated); }
            catch (e) { setError(e instanceof Error ? e.message : text('error')); } finally { setBusy(false); }
          })(); }}>{text('removePhoto', { count: i + 1 })}</button>
        </div>)}
      </div>
      <input ref={photoInput} className="sr-only" type="file" accept="image/jpeg,image/png,image/webp" multiple disabled={busy} aria-label={text('addPhoto')} onChange={e => {
        const selected = Array.from(e.target.files ?? []);
        if (selected.some(f => f.size > 10 * 1024 * 1024) || selected.length + files.length + (saved?.photos.length ?? 0) > 10) { setError(text('photoHint')); return; }
        setFiles(prev => [...prev, ...selected]); e.target.value = '';
      }} />
      {mobile && <AddFieldButton icon={ImagePlus} label={text('addPhoto')} disabled={busy} onClick={() => photoInput.current?.click()} />}
      {files.map((file, i) => <button key={`${file.name}:${i}`} type="button" className="block min-h-11 text-caption" onClick={() => setFiles(prev => prev.filter((_, n) => n !== i))}>{file.name} ×</button>)}
      <p className={mobile ? 'text-caption text-m-muted' : 'text-caption text-content-muted'}>{text('photoHint')}</p>
    </ShoppingEditorSection>
    </div>
  </ShoppingEditorFrame>;
}
