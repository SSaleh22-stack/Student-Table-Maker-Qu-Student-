// Bookmarklet code - loaded by bookmarklet-loader.js
(function() {
  'use strict';
  
  // Check if already executed (use different flag to avoid conflicts)
  if (window.__QU_BOOKMARKLET_EXECUTED_V2__) {
    console.log('Bookmarklet already executed, skipping...');
    return;
  }
  window.__QU_BOOKMARKLET_EXECUTED_V2__ = true;
  
  console.log('🔵 Bookmarklet starting execution...');
  console.log('🔵 Current page URL:', window.location.href);
  console.log('🔵 Current page title:', document.title);
  console.log('Bookmarklet code executing...');
  console.log('Current page URL:', window.location.href);
  console.log('Page title:', document.title);
  
  var parseSingleTimeSlot, parseTimeSlots, extractCoursesFromPage;
  
  parseSingleTimeSlot = function(slotText, dayMap) {
    if (!slotText) return null;
    const dayMapLocal = dayMap || { 1: 'Sun', 2: 'Mon', 3: 'Tue', 4: 'Wed', 5: 'Thu' };
    const dayNumbersMatch = slotText.match(/^\s*((?:\d+\s*)+)/);
    if (!dayNumbersMatch) return null;
    const dayNumbers = dayNumbersMatch[1].trim().split(/\s+/).map(n => parseInt(n)).filter(n => !isNaN(n));
    const days = dayNumbers.map(n => dayMapLocal[n]).filter(Boolean);
    if (days.length === 0) return null;
    const timeMatch = slotText.match(/@t\s+(\d{1,2}):(\d{2})\s*([صم])?\s*-\s*(\d{1,2}):(\d{2})\s*([صم])?/i);
    if (!timeMatch) return null;
    let startHour = parseInt(timeMatch[1]);
    const startMin = timeMatch[2];
    const startPeriod = timeMatch[3];
    let endHour = parseInt(timeMatch[4]);
    const endMin = timeMatch[5];
    const endPeriod = timeMatch[6];
    if (startPeriod === 'م' && startHour !== 12) startHour += 12;
    if (startPeriod === 'ص' && startHour === 12) startHour = 0;
    if (endPeriod === 'م' && endHour !== 12) endHour += 12;
    if (endPeriod === 'ص' && endHour === 12) endHour = 0;
    const locationMatch = slotText.match(/@r\s+(.+?)(?:\s*$|@n|@t|@)/);
    const location = locationMatch ? locationMatch[1].trim() : undefined;
    return {
      days: days,
      startTime: `${startHour.toString().padStart(2, '0')}:${startMin}`,
      endTime: `${endHour.toString().padStart(2, '0')}:${endMin}`,
      location: location
    };
  };
  
  parseTimeSlots = function(input) {
    const slots = [];
    if (!input) return slots;
    if (input.includes('@n')) {
      const dayMap = { 1: 'Sun', 2: 'Mon', 3: 'Tue', 4: 'Wed', 5: 'Thu' };
      const parts = input.split(/@n\s*/).filter(p => p.trim());
      for (const part of parts) {
        const slot = parseSingleTimeSlot(part.trim(), dayMap);
        if (slot && slot.days.length > 0) {
          slots.push(slot);
        }
      }
      return slots;
    }
    const pattern = /((?:\d+\s*)+)@t\s+(\d{1,2}):(\d{2})\s*([صم])?\s*-\s*(\d{1,2}):(\d{2})\s*([صم])?/gi;
    const matches = input.matchAll(pattern);
    const dayMap = { 1: 'Sun', 2: 'Mon', 3: 'Tue', 4: 'Wed', 5: 'Thu' };
    for (const match of matches) {
      const slot = parseSingleTimeSlot(match[0], dayMap);
      if (slot && slot.days.length > 0) {
        slots.push(slot);
      }
    }
    if (slots.length === 0) {
      const slot = parseSingleTimeSlot(input, dayMap);
      if (slot && slot.days.length > 0) {
        slots.push(slot);
      }
    }
    return slots;
  };
  
  // New portal layout (2026): a card per course with a row per section. Every section field has
  // a stable id myForm:offeredCoursesTable:<index>:<field> (code, name, camp, sec, act, hrs, st,
  // stT) and the same hidden inputs as the old table (instructor, section, examPeriod).
  var extractFromSectionCards = function() {
    const fields = new Map();
    document.querySelectorAll('[id*="offeredCoursesTable:"]').forEach(function(el) {
      const match = el.id.match(/offeredCoursesTable:(\d+):(\w+)$/);
      if (!match) return;
      const index = parseInt(match[1], 10);
      if (!fields.has(index)) fields.set(index, new Map());
      fields.get(index).set(match[2], el);
    });
    const text = function(el) { return (el && el.textContent ? el.textContent.trim() : ''); };
    const value = function(el) { return (el && el.value ? String(el.value).trim() : ''); };
    const courses = [];
    Array.from(fields.keys()).sort(function(a, b) { return a - b; }).forEach(function(index) {
      try {
        const f = fields.get(index);
        if (!f.has('sec') && !f.has('section')) return;
        const row = (f.get('sec') || f.get('section')).closest('.ocSRow, article');
        const code = text(f.get('code')) || (row && row.getAttribute('data-code') || '').trim();
        if (!code) return;
        const name = text(f.get('name')) || 'Unknown Course';
        const section = text(f.get('sec')) || '01';
        const campus = text(f.get('camp'));
        const hours = text(f.get('hrs'));
        const classTypeText = text(f.get('act')) || (row && row.getAttribute('data-act') || '').trim();
        let classType;
        if (classTypeText.includes('نظري')) classType = 'theoretical';
        else if (classTypeText.includes('عملي')) classType = 'practical';
        else if (classTypeText.includes('تمرين') || classTypeText.includes('تدريب')) classType = 'exercise';
        const statusText = text(f.get('stT')) || text(f.get('st')) || (f.get('st') ? f.get('st').className : '');
        const status = statusText.includes('مغلقة') || statusText.includes('closed')
          ? 'closed'
          : statusText.includes('مفتوحة') || statusText.includes('open') ? 'open' : undefined;
        const instructor = value(f.get('instructor'));
        const examPeriod = value(f.get('examPeriod'));
        let timeSlots = [];
        try {
          timeSlots = parseTimeSlots(value(f.get('section')));
        } catch (parseError) {
          timeSlots = [];
        }
        const allDays = new Set();
        timeSlots.forEach(function(ts) { ts.days.forEach(function(d) { allDays.add(d); }); });
        const firstSlot = timeSlots[0];
        courses.push({
          id: `${code}-${section}-${index}`,
          code: code,
          name: name,
          section: section,
          campus: campus || undefined,
          hours: hours || undefined,
          activity: classTypeText || undefined,
          days: Array.from(allDays), // empty when there is no lecture time: listed in the summary only
          startTime: firstSlot ? firstSlot.startTime : '',
          endTime: firstSlot ? firstSlot.endTime : '',
          location: firstSlot ? (firstSlot.location || undefined) : undefined,
          timeSlots: timeSlots.length > 1 ? timeSlots.map(function(ts) {
            return { days: ts.days, startTime: ts.startTime, endTime: ts.endTime, location: ts.location || undefined };
          }) : undefined,
          instructor: instructor || undefined,
          status: status,
          classType: classType,
          finalExam: examPeriod ? { day: '', startTime: '', endTime: '', date: examPeriod } : undefined,
          __originalIndex: index
        });
      } catch (error) {
        console.error(`Error parsing section ${index}:`, error);
      }
    });
    console.log(`🔵 New portal layout: extracted ${courses.length} sections`);
    return courses;
  };

  extractCoursesFromPage = function() {
    const courses = [];
    let skippedRows = 0;
    let errorRows = 0;
    try {
      console.log('🔵 Extracting courses from QU portal:', window.location.href);
      console.log('🔵 Document ready state:', document.readyState);
      console.log('🔵 Page title:', document.title);

      // Try primary selector first
      let rows = document.querySelectorAll('tbody tr[class^="ROW"]');
      console.log(`🔵 Found ${rows.length} course rows with primary selector`);

      // New portal layout: no section rows, but section fields with offeredCoursesTable ids
      if (rows.length === 0 && document.querySelector('[id*="offeredCoursesTable:"][id$=":sec"], [id*="offeredCoursesTable:"][id$=":section"]')) {
        return extractFromSectionCards();
      }

      // If no rows found, try alternative selectors (for iPad Safari)
      if (rows.length === 0) {
        console.warn('❌ NO ROWS FOUND with primary selector! Trying alternative selectors...');
        const altSelectors = [
          'tbody tr[class*="ROW"]',  // Case-insensitive
          'tbody tr[class*="row"]',  // Lowercase
          'table tbody tr',           // Any tbody tr
          'tbody tr',                  // Any tbody row
          '.dataTable tbody tr',      // DataTable
          'table tr'                  // Any table row
        ];
        
        for (const selector of altSelectors) {
          const altRows = document.querySelectorAll(selector);
          console.log(`  Trying "${selector}": ${altRows.length} rows`);
          if (altRows.length > 0) {
            console.warn(`✅ Found ${altRows.length} rows with alternative selector: ${selector}`);
            rows = altRows;
            break; // Use the first selector that finds rows
          }
        }
        
        if (rows.length === 0) {
          console.error('❌ No course rows found with any selector!');
          // Log page structure for debugging
          const tables = document.querySelectorAll('table');
          console.log('📊 Found', tables.length, 'tables on page');
          tables.forEach((table, idx) => {
            const tbodyRows = table.querySelectorAll('tbody tr');
            console.log(`  Table ${idx}: ${tbodyRows.length} tbody rows`);
          });
          return []; // Return empty array - this will trigger retry or error
        }
      }
      rows.forEach((row, index) => {
        try {
          const cells = row.querySelectorAll('td');
          if (cells.length < 8) {
            console.warn(`Row ${index} has insufficient cells (${cells.length}), expected 8`);
            skippedRows++;
            return;
          }
          const code = (cells[0]?.textContent?.trim()) || `COURSE-${index}`;
          const name = (cells[1]?.textContent?.trim()) || 'Unknown Course';
          const section = (cells[3]?.textContent?.trim()) || '01';
          const campus = (cells[2]?.textContent?.trim()) || '';
          const hours = (cells[5]?.textContent?.trim()) || ''; // credit hours, also for online courses with no lecture time
          const classTypeText = (cells[4]?.textContent?.trim()) || '';
          let classType;
          if (classTypeText.includes('نظري') || classTypeText.toLowerCase().includes('theoretical')) {
            classType = 'theoretical';
          } else if (classTypeText.includes('عملي') || classTypeText.toLowerCase().includes('practical')) {
            classType = 'practical';
          } else if (classTypeText.includes('تمرين') || classTypeText.toLowerCase().includes('exercise')) {
            classType = 'exercise';
          }
          const statusText = (cells[6]?.textContent?.trim()) || '';
          const status = statusText.includes('مغلقة') || statusText.toLowerCase().includes('closed')
            ? 'closed'
            : statusText.includes('مفتوحة') || statusText.toLowerCase().includes('open')
            ? 'open'
            : undefined;
          const lastCell = cells[7];
          let instructor = '';
          let examPeriod = '';
          let timeSlots = [];
          if (lastCell) {
            const instructorInput = lastCell.querySelector('input[name*="instructor"]');
            if (instructorInput) {
              instructor = instructorInput.value.trim();
            }
            const examInput = lastCell.querySelector('input[name*="examPeriod"]');
            if (examInput) {
              examPeriod = examInput.value.trim();
            }
            const sectionInput = lastCell.querySelector('input[name*="section"]');
            if (sectionInput && sectionInput.value) {
              try {
                timeSlots = parseTimeSlots(sectionInput.value);
              } catch (parseError) {
                console.warn(`Error parsing time slots for row ${index}:`, parseError, 'Section value:', sectionInput.value);
                timeSlots = [];
              }
            }
          }
          let course;
          if (timeSlots.length > 0) {
            const allDays = new Set();
            timeSlots.forEach(ts => ts.days.forEach(d => allDays.add(d)));
            const firstSlot = timeSlots[0];
            course = {
              id: `${code}-${section}-${index}`,
              code: code,
              name: name,
              section: section,
              campus: campus || undefined,
              hours: hours || undefined,
              activity: classTypeText || undefined,
              days: Array.from(allDays),
              startTime: firstSlot.startTime,
              endTime: firstSlot.endTime,
              location: firstSlot.location || undefined,
              timeSlots: timeSlots.length > 1 ? timeSlots.map(ts => ({
                days: ts.days,
                startTime: ts.startTime,
                endTime: ts.endTime,
                location: ts.location || undefined
              })) : undefined,
              instructor: instructor || undefined,
              status: status,
              classType: classType,
              finalExam: examPeriod ? {
                day: '', // the portal only gives the exam period number
                startTime: '',
                endTime: '',
                date: examPeriod
              } : undefined,
              __originalIndex: index // Preserve DOM order (use row index from DOM)
            };
            // Ensure __originalIndex is set
            if (course.__originalIndex === undefined) {
              course.__originalIndex = index;
            }
          } else {
            course = {
              id: `${code}-${section}-${index}`,
              code: code,
              name: name,
              section: section,
              campus: campus || undefined,
              hours: hours || undefined,
              activity: classTypeText || undefined,
              days: [], // no lecture time: listed in the summary only
              startTime: '',
              endTime: '',
              instructor: instructor || undefined,
              status: status,
              classType: classType,
              finalExam: examPeriod ? {
                day: '',
                startTime: '',
                endTime: '',
                date: examPeriod
              } : undefined,
              __originalIndex: index // Preserve DOM order (use row index from DOM)
            };
            // Ensure __originalIndex is set
            if (course.__originalIndex === undefined) {
              course.__originalIndex = index;
            }
          }
          courses.push(course);
        } catch (error) {
          console.error(`Error parsing course row ${index}:`, error, row);
          errorRows++;
        }
      });
      console.log(`🔵 Successfully extracted ${courses.length} courses from ${rows.length} rows (${skippedRows} skipped, ${errorRows} errors)`);
      if (courses.length === 0) {
        console.error('❌❌❌ EXTRACTION RETURNED 0 COURSES! ❌❌❌');
        console.error('❌ Rows found:', rows.length);
        console.error('❌ Skipped rows:', skippedRows);
        console.error('❌ Error rows:', errorRows);
      }
      if (courses.length < rows.length * 0.5) {
        console.warn(`⚠️ Warning: Only extracted ${courses.length} courses from ${rows.length} rows. This might indicate a parsing issue.`);
      }
      console.log('🔵 Returning courses array with length:', courses.length);
      return courses;
    } catch (error) {
      console.error('Error extracting courses:', error);
      return [];
    }
  };
  
  try {
    // Get language preference from web app's dashboard
    // Try multiple methods to get the language preference
    
    var isArabic = null;
    
    // Method 1: Check if language was set by bookmarklet loader
    if (typeof window.__QU_BOOKMARKLET_LANG__ !== 'undefined' && window.__QU_BOOKMARKLET_LANG__ !== null) {
      isArabic = window.__QU_BOOKMARKLET_LANG__ === true;
    }
    
    // Method 2: Try to read from localStorage (works if same origin)
    if (isArabic === null) {
      try {
        var saved = localStorage.getItem('qu-student-language');
        if (saved === 'ar') {
          isArabic = true;
        } else if (saved === 'en') {
          isArabic = false;
        }
      } catch (e) {
        // localStorage not accessible (cross-origin), continue to next method
      }
    }
    
    // Method 3: Check URL hash for language parameter (if passed from web app)
    if (isArabic === null) {
      try {
        var hash = window.location.hash;
        if (hash) {
          var langMatch = hash.match(/[#&]lang=([^&]+)/);
          if (langMatch && langMatch[1] === 'ar') {
            isArabic = true;
          } else if (langMatch && langMatch[1] === 'en') {
            isArabic = false;
          }
        }
      } catch (e) {
        // URL check failed, continue
      }
    }
    
    // Method 4: Fall back to detecting from page/browser
    if (isArabic === null) {
      isArabic = navigator.language.startsWith('ar') || document.documentElement.lang === 'ar' || document.documentElement.dir === 'rtl';
    }
    
    // Function to process courses and redirect
    function processCourses(courses) {
    
      const validCourses = courses.filter(c => c && c.code && c.name);
      console.log('Valid courses after filtering:', validCourses.length);
      
      if (!validCourses || validCourses.length === 0) {
        const message = isArabic
          ? 'خطأ: المقررات المستخرجة غير صالحة. تحقق من وحدة التحكم للتفاصيل.'
          : 'Error: Extracted courses are invalid. Check console for details.';
        alert(message);
        console.error('Invalid courses:', courses);
        console.error('Stopping execution - no valid courses');
        console.error('❌ NOT REDIRECTING - No valid courses found');
        return; // IMPORTANT: Don't redirect if no valid courses
      }
      
      console.log('✅ Valid courses found:', validCourses.length);
      console.log('✅ Proceeding with redirect...');
      
      const coursesJson = JSON.stringify(validCourses);
      const encodedCourses = encodeURIComponent(coursesJson);
      console.log('Courses JSON length:', coursesJson.length);
      console.log('Encoded courses length:', encodedCourses.length);
      console.log('Number of courses:', validCourses.length);
      console.log('First course sample:', validCourses[0]);
      
      try {
        localStorage.setItem('qu-student-courses', coursesJson);
        localStorage.setItem('qu-student-courses-timestamp', Date.now().toString());
        console.log('Saved ' + validCourses.length + ' courses to localStorage');
      } catch (storageError) {
        console.warn('Could not save to localStorage (cross-origin):', storageError);
        // Continue anyway - we'll pass via URL
      }
      // Get current language preference to pass to web app
      var currentLang = isArabic ? 'ar' : 'en';
      // Detect if we're on localhost or production
      // The bookmarklet runs on QU portal, so window.location.hostname will be stu-gate.qu.edu.sa
      // We need to check where the bookmarklet script was loaded from, not where it's running
      let webAppUrl;
      if (typeof window.__QU_BOOKMARKLET_BASE_URL__ !== 'undefined') {
        // Extract base URL from where bookmarklet was loaded
        const scriptUrl = window.__QU_BOOKMARKLET_BASE_URL__;
        console.log('🔵 Bookmarklet script URL:', scriptUrl);
        // Remove bookmarklet-code.js from the end to get base URL
        webAppUrl = scriptUrl.replace(/\/bookmarklet-code\.js.*$/, '/');
        console.log('🔵 Extracted web app URL:', webAppUrl);
      } else {
        // Fallback: check if we can detect localhost from script src
        // Try to find the script tag that loaded this code
        const scripts = document.querySelectorAll('script[src*="bookmarklet-code"]');
        if (scripts.length > 0) {
          const scriptSrc = scripts[scripts.length - 1].src;
          console.log('🔵 Found script src:', scriptSrc);
          if (scriptSrc.includes('localhost') || scriptSrc.includes('127.0.0.1')) {
            webAppUrl = scriptSrc.replace(/\/bookmarklet-code\.js.*$/, '/');
            console.log('🔵 Detected localhost from script src:', webAppUrl);
          } else {
            webAppUrl = 'https://SSaleh22-stack.github.io/Student-Table-Maker-Qu-Student-/';
          }
        } else {
          // Default to production
          webAppUrl = 'https://SSaleh22-stack.github.io/Student-Table-Maker-Qu-Student-/';
        }
      }
      
      console.log('✅ Final web app URL:', webAppUrl);
      // Detect if we're using localhost
      const isLocalhost = webAppUrl.includes('localhost') || webAppUrl.includes('127.0.0.1');
      // CRITICAL VALIDATION: Ensure we have valid encoded courses data
      if (!encodedCourses || encodedCourses === 'null' || encodedCourses === 'undefined' || encodedCourses.length < 10) {
        const message = isArabic
          ? 'خطأ: لا توجد بيانات مقررات صالحة للتحويل. تحقق من وحدة التحكم.'
          : 'Error: No valid course data to redirect with. Check console.';
        alert(message);
        console.error('❌ CRITICAL ERROR: Encoded courses is invalid');
        console.error('❌ encodedCourses:', encodedCourses);
        console.error('❌ encodedCourses length:', encodedCourses?.length);
        console.error('❌ validCourses:', validCourses);
        console.error('❌ NOT REDIRECTING - Invalid course data');
        return;
      }
      
      const urlWithData = webAppUrl + '#courses=' + encodedCourses + '&lang=' + currentLang;
      console.log('✅ Web app URL:', webAppUrl);
      console.log('✅ Is localhost:', isLocalhost);
      console.log('✅ Opening web app with courses data in URL');
      console.log('✅ URL length:', urlWithData.length);
      console.log('✅ Encoded courses length:', encodedCourses.length);
      console.log('✅ URL preview (first 200 chars):', urlWithData.substring(0, 200));
      console.log('✅ About to redirect with', validCourses.length, 'courses');
      
      // Double-check: if URL is too long, it might be truncated by browser
      if (urlWithData.length > 2000000) {
        console.warn('⚠️ Warning: URL is very long (' + urlWithData.length + ' chars). Some browsers may truncate URLs over 2MB.');
      }
      
      // Detect Safari browser (including iPad)
      const isSafari = /^((?!chrome|android).)*safari/i.test(navigator.userAgent) || 
                       (navigator.vendor && navigator.vendor.indexOf('Apple') > -1 && navigator.userAgent && !navigator.userAgent.match('CriOS') && !navigator.userAgent.match('FxiOS'));
      const isIPad = /iPad/i.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
      
      if (isSafari || isIPad) {
        // Safari/iPad: Use location.href directly (Safari blocks window.open from bookmarklets)
        // Add small delay to ensure localStorage is saved before redirect
        const message = isArabic
          ? '✅ تم استخراج ' + validCourses.length + ' مقرر بنجاح!\n\nجاري إعادة التوجيه إلى صانع الجدول...'
          : '✅ Successfully extracted ' + validCourses.length + ' courses!\n\nRedirecting to table maker...';
        alert(message);
        
        // Small delay to ensure localStorage is persisted (especially important on iPad)
        setTimeout(function() {
          console.log('✅ Redirecting to:', urlWithData.substring(0, 100) + '...');
          window.location.href = urlWithData;
        }, 100);
      } else {
        // Chrome and other browsers: Try to open in new tab
        const message = isArabic
          ? '✅ تم استخراج ' + validCourses.length + ' مقرر بنجاح!\n\nجاري فتح صانع الجدول في تبويب جديد...'
          : '✅ Successfully extracted ' + validCourses.length + ' courses!\n\nOpening table maker in new tab...';
        alert(message);
        const newWindow = window.open(urlWithData, '_blank');
        // If popup was blocked, fall back to redirect
        if (!newWindow || newWindow.closed || typeof newWindow.closed === 'undefined') {
          window.location.href = urlWithData;
        }
      }
    }
    
    // Function to attempt extraction with retry logic (for iPad where DOM might not be ready)
    function attemptExtractionWithRetry(maxRetries, retryDelay, callback) {
      maxRetries = maxRetries || 5; // Increased retries for iPad
      retryDelay = retryDelay || 1000; // Longer delay for iPad (1 second)
      
      console.log('🔵🔵🔵 CALLING extractCoursesFromPage() 🔵🔵🔵');
      console.log('🔵 Attempt:', (5 - maxRetries + 1), 'of 5');
      let courses = extractCoursesFromPage();
      console.log('🔵🔵🔵 EXTRACTION COMPLETE 🔵🔵🔵');
      console.log('🔵 Extracted courses:', courses);
      console.log('🔵 Number of courses extracted:', courses ? courses.length : 0);
      console.log('🔵 Courses is array?', Array.isArray(courses));
      console.log('🔵 Courses type:', typeof courses);
      
      // If no courses found and we have retries left, wait and retry (iPad DOM might not be ready)
      if ((!courses || courses.length === 0) && maxRetries > 0) {
        // Check all possible selectors to see if anything exists
        const primaryRows = document.querySelectorAll('tbody tr[class^="ROW"]').length;
        const altRows = document.querySelectorAll('tbody tr').length;
        const allRows = document.querySelectorAll('tr').length;
        console.warn(`⚠️ No courses found. Primary rows: ${primaryRows}, Alt rows: ${altRows}, All rows: ${allRows}`);
        console.warn(`⚠️ Retrying in ${retryDelay}ms... (${maxRetries} retries left)`);
        console.warn(`⚠️ Document ready state: ${document.readyState}`);
        
        // Wait and retry with longer delay
        setTimeout(function() {
          attemptExtractionWithRetry(maxRetries - 1, retryDelay, callback);
        }, retryDelay);
        return;
      }
      
      // If still no courses after retries, show error
      if (!courses || courses.length === 0) {
        const primaryRows = document.querySelectorAll('tbody tr[class^="ROW"]').length;
        const altRows = document.querySelectorAll('tbody tr').length;
        const allRows = document.querySelectorAll('tr').length;
        console.error('❌ No courses extracted after all retries. Check the page structure.');
        console.error('Page URL:', window.location.href);
        console.error('Page title:', document.title);
        console.error('Document ready state:', document.readyState);
        console.error('Primary rows found:', primaryRows);
        console.error('Alternative rows found:', altRows);
        console.error('All rows found:', allRows);
        
        // Try alternative selectors to help debug
        const altSelectors = [
          'tbody tr',
          'table tr',
          'tr[class*="ROW"]',
          'tr[class*="row"]'
        ];
        console.log('Final check - trying alternative selectors:');
        altSelectors.forEach(selector => {
          const count = document.querySelectorAll(selector).length;
          if (count > 0) {
            console.log(`  ${selector}: ${count} elements found`);
          }
        });
        
        const message = isArabic 
          ? `لم يتم العثور على مقررات في هذه الصفحة.\n\nالصفحة: ${document.title}\nالعنوان: ${window.location.href}\n\nتأكد من:\n1. أنك في صفحة المقررات المطروحة\n2. أن الجدول مرئي ومحمّل بالكامل\n3. انتظر قليلاً ثم حاول مرة أخرى`
          : `No courses found on this page.\n\nPage: ${document.title}\nURL: ${window.location.href}\n\nMake sure:\n1. You are on the QU student portal course page (offeredCourses)\n2. The course table is visible and fully loaded\n3. Wait a moment and try again`;
        alert(message);
        console.error('Stopping execution - no courses to extract');
        return; // IMPORTANT: Don't redirect if no courses found
      }
      
      // Success - process courses
      callback(courses);
    }
    
    // Start extraction with retry logic (5 retries, 1 second delay for iPad Safari)
    attemptExtractionWithRetry(5, 1000, processCourses);
  } catch (error) {
    console.error('Bookmarklet error:', error);
    console.error('Error stack:', error.stack);
    const errorMessage = isArabic
      ? 'خطأ في استخراج المقررات: ' + (error.message || String(error))
      : 'Error extracting courses: ' + (error.message || String(error));
    alert(errorMessage);
  }
})();

