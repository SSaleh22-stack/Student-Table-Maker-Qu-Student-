/**
 * «حذف الكل» on the offered courses list (CourseList.tsx). When the list holds both imported courses
 * and courses added by hand, the student chooses which to delete; otherwise it only asks to confirm.
 * Deleted courses' sections leave the timetable too (App.tsx deleteCourses).
 */
import React, { useEffect } from 'react';
import { createPortal } from 'react-dom';
import { useLanguage } from '../contexts/LanguageContext';
import type { Course } from '../types';
import { codeKey, isManualCourse } from '../lib/courseList';
import { coursesLabel } from '../lib/courseTheme';
import Icon from './Icon';
import './ConfirmationModal.css';

interface Props {
  courses: Course[];
  /** Whether a course (by code) has a section in the timetable */
  inTimetable: (code: string) => boolean;
  onDelete: (scope: 'imported' | 'all') => void;
  onCancel: () => void;
}

const countCodes = (list: Course[]) => new Set(list.map((c) => codeKey(c.code))).size;

const DeleteAllDialog: React.FC<Props> = ({ courses, inTimetable, onDelete, onCancel }) => {
  const { language } = useLanguage();
  const isAr = language === 'ar';
  const imported = courses.filter((c) => !isManualCourse(c));
  const manual = courses.filter(isManualCourse);
  const both = imported.length > 0 && manual.length > 0;
  const touchesTimetable = courses.some((c) => inTimetable(c.code));

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onCancel();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onCancel]);

  const timetableNote = touchesTimetable
    ? isAr
      ? ' ستُزال شعبها من جدولك أيضاً.'
      : ' Their sections will be removed from your timetable too.'
    : '';
  const message = both
    ? isAr
      ? `في القائمة مقررات مستوردة (${coursesLabel(countCodes(imported), language)}) ومقررات أضفتها يدوياً (${coursesLabel(countCodes(manual), language)}). ماذا تريد أن تحذف؟${timetableNote}`
      : `The list has imported courses (${coursesLabel(countCodes(imported), language)}) and courses you added by hand (${coursesLabel(countCodes(manual), language)}). What should be deleted?${timetableNote}`
    : isAr
      ? `حذف كل المقررات في القائمة (${coursesLabel(countCodes(courses), language)})؟${timetableNote}`
      : `Delete every course in the list (${coursesLabel(countCodes(courses), language)})?${timetableNote}`;

  return createPortal(
    <div className="qs-modal-overlay confirm-overlay" onClick={onCancel}>
      <div
        className="qs-modal confirm-modal"
        role="alertdialog"
        aria-modal="true"
        aria-labelledby="delete-all-title"
        aria-describedby="delete-all-message"
        dir={isAr ? 'rtl' : 'ltr'}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="confirm-body">
          <span className="confirm-icon is-danger">
            <Icon name="trash" size={26} />
          </span>
          <h3 id="delete-all-title" className="confirm-title">
            {isAr ? 'حذف المقررات' : 'Delete courses'}
          </h3>
          <p id="delete-all-message" className="confirm-message">
            {message}
          </p>
        </div>
        <div className={`confirm-footer${both ? ' is-stacked' : ''}`}>
          {both ? (
            <>
              <button type="button" className="qs-btn qs-btn-danger" onClick={() => onDelete('imported')}>
                {isAr ? 'المستوردة فقط' : 'Imported only'}
              </button>
              <button type="button" className="qs-btn qs-btn-danger-outline" onClick={() => onDelete('all')}>
                {isAr ? 'كل المقررات' : 'Every course'}
              </button>
            </>
          ) : (
            <button type="button" className="qs-btn qs-btn-danger" onClick={() => onDelete('all')}>
              {isAr ? 'حذف الكل' : 'Delete all'}
            </button>
          )}
          <button type="button" className="qs-btn qs-btn-ghost" onClick={onCancel} autoFocus>
            {isAr ? 'إلغاء' : 'Cancel'}
          </button>
        </div>
      </div>
    </div>,
    document.body,
  );
};

export default DeleteAllDialog;
