import React from "react";
import {
  AlertCircle,
  CheckCircle2,
  Clock,
  FileText,
  Sparkles,
  XCircle,
} from "lucide-react";
import {
  INGESTION_STATUS_LABELS,
  PYQ_PROVENANCE_LABELS,
  type PyqProvenanceTier,
  classifyQuestionProvenance,
  getExamTypeLabel,
  getPaperVerificationLabel,
} from "../../../pyq/pyqRepository";
import type {
  PyqCollectionType,
  PyqExamType,
  PyqIngestionStatus,
  QuestionRecord,
  QuestionVerificationStatus,
} from "../../../types";

const TIER_STYLES: Record<PyqProvenanceTier, string> = {
  official_verified_pyq:
    "bg-emerald-500/12 border-emerald-500/40 text-emerald-700 dark:text-emerald-300",
  user_entered_pyq:
    "bg-amber-500/12 border-amber-500/40 text-amber-700 dark:text-amber-300",
  manual_practice:
    "bg-slate-500/10 border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-300",
  ai_generated:
    "bg-violet-500/12 border-violet-500/40 text-violet-700 dark:text-violet-300",
};

export const QuestionProvenanceBadge: React.FC<{
  question: Pick<QuestionRecord, "sourceType" | "verificationStatus">;
}> = ({ question }) => {
  const tier = classifyQuestionProvenance(question);
  const Icon =
    tier === "official_verified_pyq"
      ? CheckCircle2
      : tier === "user_entered_pyq"
        ? AlertCircle
        : tier === "ai_generated"
          ? Sparkles
          : FileText;

  return (
    <span
      className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md border text-[11px] font-medium whitespace-nowrap ${TIER_STYLES[tier]}`}
    >
      <Icon className="w-3 h-3 shrink-0" />
      <span>{PYQ_PROVENANCE_LABELS[tier]}</span>
    </span>
  );
};

export const PaperVerificationBadge: React.FC<{
  status: QuestionVerificationStatus;
  managedBy?: "official_cbse_sync" | "user";
}> = ({ status, managedBy }) => {
  const isOfficial = status === "official_verified";
  return (
    <span
      className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md border text-[11px] font-medium whitespace-nowrap ${
        isOfficial
          ? "bg-emerald-500/12 border-emerald-500/40 text-emerald-700 dark:text-emerald-300"
          : managedBy === "official_cbse_sync"
            ? "bg-sky-500/12 border-sky-500/40 text-sky-700 dark:text-sky-300"
            : "bg-amber-500/12 border-amber-500/40 text-amber-700 dark:text-amber-300"
      }`}
    >
      {isOfficial ? (
        <CheckCircle2 className="w-3 h-3 shrink-0" />
      ) : (
        <AlertCircle className="w-3 h-3 shrink-0" />
      )}
      <span>{getPaperVerificationLabel(status, managedBy)}</span>
    </span>
  );
};

export const IngestionStatusBadge: React.FC<{
  status: PyqIngestionStatus | "missing";
}> = ({ status }) => {
  const style =
    status === "text_extraction_completed"
      ? "bg-emerald-500/12 border-emerald-500/40 text-emerald-700 dark:text-emerald-300"
      : status === "official_document_retrieved" || status === "official_source_confirmed"
        ? "bg-sky-500/12 border-sky-500/40 text-sky-700 dark:text-sky-300"
        : status === "text_requires_review"
          ? "bg-amber-500/12 border-amber-500/40 text-amber-700 dark:text-amber-300"
          : "bg-rose-500/12 border-rose-500/40 text-rose-700 dark:text-rose-300";

  const Icon =
    status === "text_extraction_completed"
      ? CheckCircle2
      : status === "unavailable_or_failed" || status === "missing"
        ? XCircle
        : status === "text_requires_review"
          ? Clock
          : FileText;

  return (
    <span
      className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md border text-[11px] font-medium whitespace-nowrap ${style}`}
    >
      <Icon className="w-3 h-3 shrink-0" />
      <span>{INGESTION_STATUS_LABELS[status]}</span>
    </span>
  );
};

export const ExamTypeBadge: React.FC<{
  examType?: PyqExamType;
  collectionType?: PyqCollectionType;
}> = ({ examType, collectionType }) => {
  if (collectionType === "sample_paper") {
    return (
      <span className="inline-flex items-center px-2 py-0.5 rounded-md border text-[11px] font-medium bg-indigo-500/10 border-indigo-500/35 text-indigo-700 dark:text-indigo-300 whitespace-nowrap">
        Official SQP
      </span>
    );
  }
  const isComptt = examType === "compartment";
  return (
    <span
      className={`inline-flex items-center px-2 py-0.5 rounded-md border text-[11px] font-medium whitespace-nowrap ${
        isComptt
          ? "bg-amber-500/10 border-amber-500/35 text-amber-700 dark:text-amber-300"
          : "bg-slate-500/10 border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-300"
      }`}
    >
      {getExamTypeLabel(examType)}
    </span>
  );
};
