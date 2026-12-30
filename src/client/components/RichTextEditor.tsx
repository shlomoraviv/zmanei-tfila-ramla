import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import {
  AlignCenter,
  AlignLeft,
  AlignRight,
  Bold,
  Heading2,
  Heading3,
  ImagePlus,
  Italic,
  Link as LinkIcon,
  List,
  ListOrdered,
  Minus,
  Pilcrow,
  Quote,
  Redo2,
  RemoveFormatting,
  Strikethrough,
  Underline,
  Undo2,
} from 'lucide-react';
import { MAX_IMAGE_BYTES } from '../../shared/constants';
import { api, errorMessage } from '../lib/api';
import { cx } from '../lib/format';
import { Spinner, useToast } from './ui';

interface UploadResponse {
  ok: true;
  key: string;
  url: string;
  mime: string;
  size: number;
}

const TEXT_COLORS = ['#16292c', '#0f5b63', '#b07a1c', '#b03838', '#2f7d4f', '#5b6470'];
const HIGHLIGHT_COLORS = ['#fdf0c2', '#d6eef0', '#f8dcdc', '#dff0da', '#ece4f7'];
const FONT_SIZES: Array<{ label: string; title: string; size: string }> = [
  { label: 'S', title: 'טקסט קטן', size: '2' },
  { label: 'M', title: 'טקסט רגיל', size: '3' },
  { label: 'L', title: 'טקסט גדול', size: '5' },
  { label: 'XL', title: 'כותרת גדולה', size: '6' },
];

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function normalizeUrl(raw: string): string | null {
  const value = raw.trim();
  if (!value) return null;
  if (/^https?:\/\//i.test(value) || /^mailto:/i.test(value)) return value;
  if (/^[\w.-]+\.[a-z]{2,}(\/.*)?$/i.test(value)) return `https://${value}`;
  return null;
}

function ToolButton({
  onClick,
  title,
  children,
  active,
  disabled,
  className,
}: {
  onClick: () => void;
  title: string;
  children: ReactNode;
  active?: boolean;
  disabled?: boolean;
  className?: string;
}) {
  return (
    <button
      type="button"
      className={cx('rte-tool', active && 'is-active', className)}
      title={title}
      aria-label={title}
      disabled={disabled}
      onMouseDown={(e) => e.preventDefault()}
      onClick={onClick}
    >
      {children}
    </button>
  );
}

export function RichTextEditor({
  initialHtml,
  onChange,
  placeholder = 'כתבו כאן את תוכן ההודעה…',
  error,
}: {
  initialHtml: string;
  onChange: (html: string) => void;
  placeholder?: string;
  error?: boolean;
}) {
  const editorRef = useRef<HTMLDivElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const savedRangeRef = useRef<Range | null>(null);
  const onChangeRef = useRef(onChange);
  onChangeRef.current = onChange;
  const [uploading, setUploading] = useState(false);
  const [hasContent, setHasContent] = useState(Boolean(initialHtml.trim()));
  const [linkMode, setLinkMode] = useState(false);
  const toast = useToast();

  useEffect(() => {
    const el = editorRef.current;
    if (!el) return;
    el.innerHTML = initialHtml || '';
    setHasContent(Boolean(el.textContent?.trim() || el.querySelector('img')));
    document.execCommand('styleWithCSS', false, 'true');
    // Mount-only initialization: the editor is intentionally uncontrolled while typing.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const emitChange = useCallback(() => {
    const el = editorRef.current;
    if (!el) return;
    setHasContent(Boolean(el.textContent?.trim() || el.querySelector('img')));
    onChangeRef.current(el.innerHTML);
  }, []);

  const focusEditor = () => {
    const el = editorRef.current;
    if (!el) return;
    el.focus();
    document.execCommand('styleWithCSS', false, 'true');
  };

  const exec = (command: string, value?: string) => {
    focusEditor();
    document.execCommand(command, false, value);
    emitChange();
  };

  const placeCaretAtEnd = () => {
    const el = editorRef.current;
    if (!el) return;
    const range = document.createRange();
    range.selectNodeContents(el);
    range.collapse(false);
    const sel = window.getSelection();
    sel?.removeAllRanges();
    sel?.addRange(range);
  };

  const restoreSelection = (): Range | null => {
    const el = editorRef.current;
    if (!el) return null;
    const saved = savedRangeRef.current;
    if (saved && el.contains(saved.commonAncestorContainer)) {
      const sel = window.getSelection();
      sel?.removeAllRanges();
      sel?.addRange(saved);
      return saved;
    }
    return null;
  };

  const insertLink = () => {
    const el = editorRef.current;
    if (!el) return;
    focusEditor();
    const sel = window.getSelection();
    const selectedText = sel && sel.rangeCount > 0 ? sel.toString().trim() : '';
    setLinkMode(true);
    const urlInput = window.prompt('הזינו כתובת קישור (למשל https://example.com):', 'https://');
    setLinkMode(false);
    if (urlInput === null) return;
    const url = normalizeUrl(urlInput);
    if (!url) {
      toast.error('הכתובת שהוזנה אינה תקינה. יש להזין כתובת שמתחילה ב־https://');
      return;
    }
    if (selectedText) {
      focusEditor();
      restoreSelection();
      document.execCommand('createLink', false, url);
    } else {
      const labelInput = window.prompt('מה יוצג כטקסט הקישור?', url);
      if (labelInput === null) return;
      const text = labelInput.trim() || url;
      focusEditor();
      placeCaretAtEnd();
      document.execCommand(
        'insertHTML',
        false,
        `<a href="${escapeHtml(url)}" target="_blank" rel="noopener noreferrer nofollow">${escapeHtml(text)}</a>`,
      );
    }
    emitChange();
  };

  const captureSelection = () => {
    const el = editorRef.current;
    const sel = window.getSelection();
    if (!el || !sel || sel.rangeCount === 0) {
      savedRangeRef.current = null;
      return;
    }
    const range = sel.getRangeAt(0);
    if (el.contains(range.commonAncestorContainer)) savedRangeRef.current = range.cloneRange();
    else savedRangeRef.current = null;
  };

  const openImagePicker = () => {
    captureSelection();
    fileInputRef.current?.click();
  };

  const handleImageFile = async (file: File | undefined) => {
    if (!file) return;
    const allowed = ['image/jpeg', 'image/png', 'image/webp', 'image/gif'];
    if (!allowed.includes(file.type)) {
      toast.error('סוג הקובץ אינו נתמך. אפשר להעלות תמונת JPG, PNG, WEBP או GIF.');
      return;
    }
    if (file.size > MAX_IMAGE_BYTES) {
      toast.error('התמונה גדולה מדי. הגודל המרבי הוא 5MB.');
      return;
    }
    setUploading(true);
    try {
      const form = new FormData();
      form.append('file', file);
      const res = await api<UploadResponse>('/api/admin/uploads', { method: 'POST', form });
      focusEditor();
      if (restoreSelection()) {
        document.execCommand('insertImage', false, res.url);
      } else {
        placeCaretAtEnd();
        document.execCommand('insertImage', false, res.url);
      }
      emitChange();
      toast.success('התמונה הועלתה ושולבה בהודעה');
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setUploading(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  return (
    <div className={cx('rte', error && 'has-error')}>
      <div className="rte-toolbar" role="toolbar" aria-label="עריכה עשירה">
        <div className="rte-group">
          <ToolButton title="כותרת ראשית" onClick={() => exec('formatBlock', '<h2>')}><Heading2 size={17} /></ToolButton>
          <ToolButton title="כותרת משנית" onClick={() => exec('formatBlock', '<h3>')}><Heading3 size={17} /></ToolButton>
          <ToolButton title="פסקה רגילה" onClick={() => exec('formatBlock', '<p>')}><Pilcrow size={17} /></ToolButton>
          <ToolButton title="ציטוט" onClick={() => exec('formatBlock', '<blockquote>')}><Quote size={17} /></ToolButton>
        </div>
        <span className="rte-sep" aria-hidden="true" />
        <div className="rte-group">
          <ToolButton title="הדגשה" onClick={() => exec('bold')}><Bold size={17} /></ToolButton>
          <ToolButton title="נטוי" onClick={() => exec('italic')}><Italic size={17} /></ToolButton>
          <ToolButton title="קו תחתון" onClick={() => exec('underline')}><Underline size={17} /></ToolButton>
          <ToolButton title="קו חוצה" onClick={() => exec('strikethrough')}><Strikethrough size={17} /></ToolButton>
        </div>
        <span className="rte-sep" aria-hidden="true" />
        <div className="rte-group" role="group" aria-label="גודל טקסט">
          {FONT_SIZES.map((f) => (
            <button
              key={f.size}
              type="button"
              className={cx('rte-tool rte-size-tool', `rte-size-${f.label.toLowerCase()}`)}
              title={f.title}
              aria-label={f.title}
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => exec('fontSize', f.size)}
            >
              {f.label}
            </button>
          ))}
        </div>
        <span className="rte-sep" aria-hidden="true" />
        <div className="rte-group">
          <ToolButton title="יישור לימין" onClick={() => exec('justifyRight')}><AlignRight size={17} /></ToolButton>
          <ToolButton title="מרכוז" onClick={() => exec('justifyCenter')}><AlignCenter size={17} /></ToolButton>
          <ToolButton title="יישור לשמאל" onClick={() => exec('justifyLeft')}><AlignLeft size={17} /></ToolButton>
        </div>
        <span className="rte-sep" aria-hidden="true" />
        <div className="rte-group">
          <ToolButton title="רשימה עם תבליטים" onClick={() => exec('insertUnorderedList')}><List size={17} /></ToolButton>
          <ToolButton title="רשימה ממוספרת" onClick={() => exec('insertOrderedList')}><ListOrdered size={17} /></ToolButton>
          <ToolButton title="קו מפריד" onClick={() => exec('insertHorizontalRule')}><Minus size={17} /></ToolButton>
        </div>
        <span className="rte-sep" aria-hidden="true" />
        <div className="rte-group">
          <ToolButton title="הוספת קישור" onClick={insertLink} disabled={linkMode}>
            <LinkIcon size={17} />
          </ToolButton>
          <ToolButton title="הוספת תמונה" onClick={openImagePicker} disabled={uploading}>
            {uploading ? <Spinner size={16} /> : <ImagePlus size={17} />}
          </ToolButton>
          <ToolButton title="ניקוי עיצוב" onClick={() => exec('removeFormat')}><RemoveFormatting size={17} /></ToolButton>
        </div>
        <span className="rte-sep" aria-hidden="true" />
        <div className="rte-group">
          <ToolButton title="ביטול פעולה" onClick={() => exec('undo')}><Undo2 size={17} /></ToolButton>
          <ToolButton title="חזרה על פעולה" onClick={() => exec('redo')}><Redo2 size={17} /></ToolButton>
        </div>
        <span className="rte-sep" aria-hidden="true" />
        <div className="rte-group rte-colors" role="group" aria-label="צבע טקסט">
          {TEXT_COLORS.map((color) => (
            <button
              key={color}
              type="button"
              className="rte-color"
              style={{ backgroundColor: color }}
              title={`צבע טקסט ${color}`}
              aria-label={`צבע טקסט ${color}`}
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => exec('foreColor', color)}
            />
          ))}
        </div>
        <div className="rte-group rte-colors" role="group" aria-label="צבע רקע">
          {HIGHLIGHT_COLORS.map((color) => (
            <button
              key={color}
              type="button"
              className="rte-color rte-color-highlight"
              style={{ backgroundColor: color }}
              title={`הדגשת רקע ${color}`}
              aria-label={`הדגשת רקע ${color}`}
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => exec('hiliteColor', color)}
            />
          ))}
        </div>
      </div>

      <input
        ref={fileInputRef}
        type="file"
        accept="image/jpeg,image/png,image/webp,image/gif"
        className="sr-only"
        tabIndex={-1}
        onChange={(e) => handleImageFile(e.target.files?.[0])}
      />

      <div
        ref={editorRef}
        className={cx('rte-editor rich-content', !hasContent && 'is-empty')}
        contentEditable
        role="textbox"
        aria-multiline="true"
        aria-label="תוכן ההודעה"
        data-placeholder={placeholder}
        onInput={emitChange}
        onMouseUp={captureSelection}
        onKeyUp={captureSelection}
      />
      <div className="rte-foot">
        <span>{uploading ? 'מעלה תמונה…' : 'אפשר להדביק טקסט, לעצב צבעים, להוסיף קישורים ותמונות. התוכן נשמר מאובטח ומנוקה אוטומטית.'}</span>
      </div>
    </div>
  );
}
