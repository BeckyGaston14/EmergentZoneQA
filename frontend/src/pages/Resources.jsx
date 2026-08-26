import ResourceList from "../components/ResourceList";
import { useNavigate } from "react-router-dom";
import { useCollection } from "../lib/hooks";

const MUNI_ADD = [{ key: "name", label: "Municipality" }, { key: "state", label: "State" }];

export function Projects() {
  return <ResourceList title="Testing Projects" singular="Testing Project" subtitle="Groups of related test cases." collection="projects" attachable="project"
    initial={{ status: "Active", priority: "Medium", completion: 0 }}
    columns={[
      { key: "name", label: "Project", render: (r) => <span className="font-semibold text-[var(--navy)]">{r.name}</span> },
      { key: "owner", label: "Owner" },
      { key: "status", label: "Status" },
      { key: "priority", label: "Priority" },
      { key: "bassett_version", label: "Bassett Version" },
      { key: "completion", label: "Complete", render: (r) => `${r.completion || 0}%` },
    ]}
    fields={[
      { key: "name", label: "Project Name", col: 2 },
      { key: "description", label: "Description", type: "textarea", col: 2 },
      { key: "owner", label: "Owner" },
      { key: "priority", label: "Priority", type: "select", options: ["Low", "Medium", "High", "Critical"] },
      { key: "status", label: "Status", type: "select", options: ["Active", "On Hold", "Completed", "Archived"] },
      { key: "bassett_version", label: "Bassett Version", type: "relation", collection: "versions", labelFn: (v) => v.name },
      { key: "start_date", label: "Start Date", type: "date" },
      { key: "target_date", label: "Target Completion", type: "date" },
      { key: "completion", label: "Completion %", type: "number" },
      { key: "notes", label: "Notes", type: "textarea", col: 2 },
    ]} />;
}

export function Municipalities() {
  return <ResourceList title="Municipalities" singular="Municipality" subtitle="Reusable jurisdiction records — knowledge hub per municipality." collection="municipalities"
    columns={[
      { key: "name", label: "Municipality", render: (r) => <span className="font-semibold text-[var(--navy)]">{r.name}</span> },
      { key: "state", label: "State" },
      { key: "county", label: "County" },
      { key: "primary_code", label: "Primary Code" },
      { key: "latest_amendment_date", label: "Latest Amendment", render: (r) => r.latest_amendment_date || "—" },
      { key: "last_verified", label: "Last Verified" },
    ]}
    fields={[
      { key: "name", label: "Municipality" }, { key: "state", label: "State" },
      { key: "county", label: "County" }, { key: "muni_type", label: "Type", type: "select", options: ["City", "County", "Town", "Village", "Township", "Unincorporated"] },
      { key: "primary_code", label: "Primary Zoning Code", col: 2 },
      { key: "code_url", label: "Code URL" }, { key: "map_url", label: "Zoning Map URL" },
      { key: "code_effective_date", label: "Code Effective Date", type: "date" }, { key: "last_verified", label: "Last Verified Date", type: "date" },
      { key: "latest_amendment_date", label: "Latest Known Amendment Date (drives evidence freshness flags)", type: "date" },
      { key: "notes", label: "Notes", type: "textarea", col: 2 },
    ]} />;
}

export function Properties() {
  return <ResourceList title="Properties" singular="Property" subtitle="Property-specific testing records." collection="properties"
    columns={[
      { key: "name", label: "Property", render: (r) => <span className="font-semibold text-[var(--navy)]">{r.name}</span> },
      { key: "address", label: "Address" },
      { key: "zoning_district", label: "District" },
      { key: "property_type", label: "Type" },
    ]}
    fields={[
      { key: "name", label: "Property Name", col: 2 }, { key: "address", label: "Address", col: 2 },
      { key: "municipality_id", label: "Municipality", type: "relation", collection: "municipalities", labelFn: (m) => `${m.name}, ${m.state}`, addFields: MUNI_ADD },
      { key: "property_type", label: "Property Type", type: "select", options: ["Commercial", "Residential", "Industrial", "Mixed-Use", "Vacant Land", "Agricultural"] },
      { key: "apn", label: "Parcel / APN" }, { key: "zoning_district", label: "Zoning District" },
      { key: "overlay", label: "Overlay" }, { key: "special_district", label: "Special District" },
      { key: "notes", label: "Notes", type: "textarea", col: 2 },
    ]} />;
}

const VS_STYLE = {
  "Unverified": { bg: "#fff7ed", color: "#c2410c" }, "Verification in Progress": { bg: "#eff6ff", color: "#1d4ed8" },
  "Verified": { bg: "#dcfce7", color: "#166534" }, "Superseded": { bg: "#f1f5f9", color: "#475569" },
  "Conflicting": { bg: "#fef3c7", color: "#92400e" }, "Rejected": { bg: "#fee2e2", color: "#991b1b" },
};
export const VerificationBadge = ({ value }) => {
  const s = VS_STYLE[value] || VS_STYLE.Unverified;
  return <span className="text-xs font-semibold rounded-full px-2 py-0.5" style={{ background: s.bg, color: s.color }}>{value || "Unverified"}</span>;
};

export function Evidence() {
  const { data: munis = [] } = useCollection("municipalities");
  const muniMap = Object.fromEntries(munis.map((m) => [m.id, m]));
  const staleOf = (r) => {
    if (r.superseded_date) return `Superseded ${r.superseded_date}`;
    const lad = muniMap[r.municipality_id]?.latest_amendment_date;
    if (lad && r.effective_date && r.effective_date < lad) return `Predates ${muniMap[r.municipality_id]?.name} amendment ${lad}`;
    return null;
  };
  return <ResourceList title="Ordinance Evidence" subtitle="Authoritative zoning sources & Gold Standard evidence base — full provenance per record." collection="evidence" attachable="evidence"
    columns={[
      { key: "document_name", label: "Document", render: (r) => <span className="font-semibold text-[var(--navy)]">{r.document_name}</span> },
      { key: "doc_type", label: "Type" },
      { key: "issuing_authority", label: "Issuing Authority", render: (r) => r.issuing_authority || "—" },
      { key: "citation", label: "Citation" },
      { key: "verification_status", label: "Verification", render: (r) => (
        <span>
          <VerificationBadge value={r.verification_status} />
          {r.verified_by && <span className="text-[10px] text-muted-foreground block mt-0.5">{r.verified_by}{r.verified_date ? ` · ${r.verified_date}` : ""}</span>}
        </span>
      ) },
      { key: "effective_date", label: "Effective / Freshness", render: (r) => {
        const stale = staleOf(r);
        return (
          <span>{r.effective_date || "—"}
            {stale && <span className="block mt-0.5 text-[10px] font-bold text-red-700 bg-red-50 border border-red-200 rounded-full px-1.5 py-0.5 w-fit" data-testid="evidence-stale-flag">⚠ STALE — {stale}</span>}
          </span>
        );
      } },
      { key: "conflicts_with", label: "Conflicts", render: (r) => r.conflicts_with ? <span className="text-amber-700 font-semibold text-xs">⚠ linked</span> : "—" },
    ]}
    fields={[
      { key: "document_name", label: "Document Name", col: 2 },
      { key: "municipality_id", label: "Municipality", type: "relation", collection: "municipalities", labelFn: (m) => `${m.name}, ${m.state}`, addFields: MUNI_ADD },
      { key: "doc_type", label: "Document Type / Source Type", type: "select", options: ["Ordinance Section", "Municipal Code", "Zoning Map", "Planned Development Ordinance", "Overlay", "Official Interpretation", "Municipal Correspondence", "Approval", "Property Document", "Other"] },
      { key: "jurisdiction", label: "Jurisdiction (e.g. City of New York, State of MI)" },
      { key: "issuing_authority", label: "Issuing Authority (e.g. Dept. of City Planning)" },
      { key: "document_version", label: "Ordinance / Document Version" },
      { key: "section", label: "Exact Section" },
      { key: "page_number", label: "Page Number" },
      { key: "citation", label: "Citation" },
      { key: "effective_date", label: "Effective Date", type: "date" },
      { key: "superseded_date", label: "Superseded Date (if replaced)", type: "date" },
      { key: "source_url", label: "Source URL" },
      { key: "verification_status", label: "Verification Status", type: "select", options: ["Unverified", "Verification in Progress", "Verified", "Superseded", "Conflicting", "Rejected"] },
      { key: "verified_by", label: "Verified By" },
      { key: "verified_date", label: "Verified Date", type: "date" },
      { key: "conflicts_with", label: "Conflicting Evidence (link)", type: "relation", collection: "evidence", labelFn: (e) => e.document_name },
      { key: "relevant_text", label: "Extracted Source Text", type: "textarea", col: 2 },
      { key: "notes", label: "Notes", type: "textarea", col: 2 },
    ]} />;
}
