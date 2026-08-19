import { useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { api, formatApiErrorDetail } from "../lib/api";
import { Button } from "./ui/button";
import { Paperclip, FileText, Download, Trash2, Loader2 } from "lucide-react";
import { toast } from "sonner";

const API = `${process.env.REACT_APP_BACKEND_URL}/api`;
const fmtSize = (b) => (b > 1048576 ? `${(b / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round(b / 1024))} KB`);
const isImage = (ct) => (ct || "").startsWith("image/");

export function Attachments({ entityType, entityId, canWrite, compact = false }) {
  const qc = useQueryClient();
  const fileRef = useRef(null);
  const [uploading, setUploading] = useState(false);
  const token = localStorage.getItem("zq_token");

  const { data: files = [] } = useQuery({
    queryKey: ["attachments", entityType, entityId],
    queryFn: async () => (await api.get(`/attachments?entity_type=${entityType}&entity_id=${entityId}`)).data,
    enabled: !!entityId,
  });

  const refresh = () => qc.invalidateQueries({ queryKey: ["attachments", entityType, entityId] });

  const upload = async (e) => {
    const list = Array.from(e.target.files || []);
    if (!list.length) return;
    setUploading(true);
    try {
      for (const f of list) {
        const fd = new FormData();
        fd.append("entity_type", entityType);
        fd.append("entity_id", entityId);
        fd.append("file", f);
        await api.post("/attachments/upload", fd, { headers: { "Content-Type": "multipart/form-data" } });
      }
      toast.success(`${list.length} file${list.length > 1 ? "s" : ""} attached`);
      refresh();
    } catch (err) {
      toast.error(formatApiErrorDetail(err.response?.data?.detail) || "Upload failed");
    } finally { setUploading(false); if (fileRef.current) fileRef.current.value = ""; }
  };

  const del = async (f) => { await api.delete(`/attachments/${f.id}`); toast.success("Attachment removed"); refresh(); };
  const dlUrl = (f) => `${API}/attachments/${f.id}/download?auth=${token}`;

  return (
    <div data-testid={`attachments-${entityType}`}>
      <div className="flex items-center justify-between mb-2">
        <span className="text-xs font-semibold uppercase text-muted-foreground flex items-center gap-1.5">
          <Paperclip size={12} /> Attachments{files.length > 0 && ` (${files.length})`}
        </span>
        {canWrite && (
          <>
            <Button type="button" size="sm" variant="outline" className="h-7 text-xs" disabled={uploading}
              onClick={() => fileRef.current?.click()} data-testid="attach-file-btn">
              {uploading ? <Loader2 size={12} className="mr-1 animate-spin" /> : <Paperclip size={12} className="mr-1" />}
              {uploading ? "Uploading…" : "Attach files"}
            </Button>
            <input ref={fileRef} type="file" multiple className="hidden" data-testid="attach-file-input"
              accept=".pdf,.png,.jpg,.jpeg,.gif,.webp,.txt,.csv" onChange={upload} />
          </>
        )}
      </div>
      {files.length === 0 && <p className="text-xs text-muted-foreground">{canWrite ? "No files yet — attach ordinance PDFs or screenshots." : "No attachments."}</p>}
      <div className={compact ? "space-y-1.5" : "grid sm:grid-cols-2 gap-2"}>
        {files.map((f) => (
          <div key={f.id} className="flex items-center gap-2 bg-[var(--paper)] border rounded-lg px-2.5 py-2" data-testid="attachment-item">
            {isImage(f.content_type)
              ? <a href={dlUrl(f)} target="_blank" rel="noreferrer" className="shrink-0">
                  <img src={dlUrl(f)} alt={f.original_filename} className="h-9 w-9 rounded object-cover border" />
                </a>
              : <FileText size={18} className="text-[var(--navy)] shrink-0" />}
            <div className="flex-1 min-w-0">
              <div className="text-xs font-medium text-[var(--navy)] truncate" title={f.original_filename}>{f.original_filename}</div>
              <div className="text-[10px] text-muted-foreground">{fmtSize(f.size)} · {f.uploaded_by}</div>
            </div>
            <a href={dlUrl(f)} target="_blank" rel="noreferrer" title="Open / download" className="text-muted-foreground hover:text-[var(--navy)]" data-testid="attachment-download">
              <Download size={14} />
            </a>
            {canWrite && (
              <button type="button" title="Remove" className="text-muted-foreground hover:text-destructive" onClick={() => del(f)} data-testid="attachment-delete">
                <Trash2 size={14} />
              </button>
            )}
          </div>
        ))}
      </div>
    </div>
  );
}
