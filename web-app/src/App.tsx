import React, { useState } from 'react';
import { LanguageProvider } from './contexts/LanguageContext';
import { TimetableProvider, useTimetable } from './contexts/TimetableContext';
import NavBar from './components/NavBar';
import HeroSection from './components/HeroSection';
import AppPromo from './components/AppPromo';
import Announcements from './components/Announcements';
import CourseList from './components/CourseList';
import TimetableGrid from './components/TimetableGrid';
import OfferedCoursesModal from './components/OfferedCoursesModal';
import AddCourseModal from './components/AddCourseModal';
import GpaCalculator from './components/GpaCalculator';
import AbsenceCalculator from './components/AbsenceCalculator';
import GuestImport from './components/guest/GuestImport';
import { Course } from './types';
import { codeKey, isManualCourse, MANUAL_FROM } from './lib/courseList';
import Icon from './components/Icon';
import './components/theme.css';
import './App.css';

type ViewMode = 'timetable' | 'gpa' | 'absence';

/** The offered courses list (imported, or added by hand), kept between visits */
const COURSES_KEY = 'qu-student-courses';

/** The list kept from the last visit. */
function savedCourses(): Course[] {
  try {
    const parsed = JSON.parse(localStorage.getItem(COURSES_KEY) ?? 'null');
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

const AppContent: React.FC = () => {
  const [currentView, setCurrentView] = useState<ViewMode>('timetable');
  
  // Check for GPA data on mount and navigate to GPA page if present
  React.useEffect(() => {
    const checkForGpaData = async () => {
      // Check URL parameter
      const urlParams = new URLSearchParams(window.location.search);
      if (urlParams.get('gpa') === 'true') {
        setCurrentView('gpa');
        // Remove the parameter from URL
        window.history.replaceState({}, '', window.location.pathname);
      }
    };
    
    checkForGpaData();
  }, []);
  
  const [courses, setCourses] = useState<Course[]>(savedCourses);
  const [showOfferedCoursesModal, setShowOfferedCoursesModal] = useState(false);
  const [showAddCourseModal, setShowAddCourseModal] = useState(false);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);
  const [showImport, setShowImport] = useState(false);

  // qustudent.net/?import=1 (the note an old bookmark shows) opens the import.
  React.useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    if (params.get('import') === '1') {
      setShowImport(true);
      params.delete('import');
      const rest = params.toString();
      window.history.replaceState({}, '', window.location.pathname + (rest ? `?${rest}` : '') + window.location.hash);
    }
  }, []);

  // The list is kept in this browser (read back by savedCourses on the next visit).
  React.useEffect(() => {
    try {
      localStorage.setItem(COURSES_KEY, JSON.stringify(courses));
    } catch (error) {
      console.warn('Could not save the courses:', error);
    }
  }, [courses]);

  const { removeCourseCodes } = useTimetable();
  /** Deletes courses from the list (every section), and their sections from the timetable. */
  const deleteCourses = (doomed: (c: Course) => boolean) => {
    const gone = courses.filter(doomed);
    setCourses((prev) => prev.filter((c) => !doomed(c)));
    removeCourseCodes(gone.map((c) => c.code));
  };

  const showMessage = (message: string) => {
    setSuccessMessage(message);
    setTimeout(() => setSuccessMessage(null), 5000);
  };

  return (
    <div className="app" dir="rtl">
      <div className="qs-shell">
        <NavBar currentView={currentView} onViewChange={setCurrentView} />

        {currentView === 'timetable' ? (
          <>
            <AppPromo />
            <Announcements onShowUniversities={() => setShowImport(true)} />
            <HeroSection
              hasCourses={courses.length > 0}
              onOpenOfferedCourses={() => setShowOfferedCoursesModal(true)}
              onAddCourse={() => setShowAddCourseModal(true)}
              onImport={() => setShowImport(true)}
            />
            {successMessage && (
              <div className="qs-alert qs-alert-success" role="status">
                <Icon name="check" />
                <span>{successMessage}</span>
              </div>
            )}
            <OfferedCoursesModal
              courses={courses}
              isOpen={showOfferedCoursesModal}
              onClose={() => setShowOfferedCoursesModal(false)}
            />
            {showImport && (
              <GuestImport
                courses={courses}
                onClose={() => setShowImport(false)}
                onImported={(next) => setCourses(next)}
                onShowCourses={() => {
                  setShowImport(false);
                  setShowOfferedCoursesModal(true);
                }}
              />
            )}
            <AddCourseModal
              isOpen={showAddCourseModal}
              onClose={() => setShowAddCourseModal(false)}
              onAdd={(course) => {
                // Add __originalIndex to manually added courses so they appear at the end
                const courseWithIndex = {
                  ...course,
                  __originalIndex: MANUAL_FROM + (courses.length || 0) // High number to ensure they appear after extracted courses
                };
                setCourses((prev) => [...prev, courseWithIndex]);
                setShowAddCourseModal(false);
                showMessage(`تمت إضافة المقرر "${course.code}" بنجاح. تجده في قائمة المقررات المطروحة.`);
              }}
            />
            <div className="qs-main">
              <div className="qs-main-timetable">
                <TimetableGrid />
              </div>
              <div className="qs-main-courses">
                <CourseList
                  courses={courses}
                  onDeleteCourse={(code) => deleteCourses((c) => codeKey(c.code) === codeKey(code))}
                  onDeleteAll={(scope) => deleteCourses((c) => scope === 'all' || !isManualCourse(c))}
                />
              </div>
            </div>
          </>
        ) : currentView === 'gpa' ? (
          <GpaCalculator />
        ) : (
          <AbsenceCalculator />
        )}
      </div>
    </div>
  );
};

const App: React.FC = () => {
  return (
    <LanguageProvider>
      <TimetableProvider>
        <AppContent />
      </TimetableProvider>
    </LanguageProvider>
  );
};

export default App;
