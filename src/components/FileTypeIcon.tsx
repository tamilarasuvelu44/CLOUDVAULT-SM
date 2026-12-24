import {
  FileText,
  Image as ImageIcon,
  Table2,
  Presentation,
  Music,
  Film,
  Archive,
  Code2,
  File as GenericFile,
} from 'lucide-react';
import type { FileCategory } from '../lib/types';

interface FileTypeIconProps {
  category: FileCategory;
  className?: string;
}

export function FileTypeIcon({ category, className = 'w-5 h-5' }: FileTypeIconProps) {
  switch (category) {
    case 'document':
      return <FileText className={`${className} text-sky-600 dark:text-sky-400`} />;
    case 'image':
      return <ImageIcon className={`${className} text-emerald-600 dark:text-emerald-400`} />;
    case 'spreadsheet':
      return <Table2 className={`${className} text-teal-600 dark:text-teal-400`} />;
    case 'presentation':
      return <Presentation className={`${className} text-amber-600 dark:text-amber-400`} />;
    case 'audio':
      return <Music className={`${className} text-indigo-600 dark:text-indigo-400`} />;
    case 'video':
      return <Film className={`${className} text-rose-600 dark:text-rose-400`} />;
    case 'archive':
      return <Archive className={`${className} text-orange-600 dark:text-orange-400`} />;
    case 'code':
      return <Code2 className={`${className} text-blue-600 dark:text-blue-400`} />;
    default:
      return <GenericFile className={`${className} text-slate-500 dark:text-slate-400`} />;
  }
}
