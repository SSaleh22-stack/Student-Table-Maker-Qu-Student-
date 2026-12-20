/**
 * The notebook editor (P29; Figma 06-12, 14, 18-23, 29-35; NB-24, NB-47a, NB-48, NB-49, NB-49a,
 * NB-51, NB-60, NB-62, NB-63, NB-65, NB-68, NB-81, NB-T2, NB-T3, PRD9 open time).
 *
 * STATES
 * - Opening: the canvas grey with the back button (a spinner after a moment).
 * - 'missing' / 'unreadable': EditorError (exact strings there).
 * - Read-only (made by a newer app version): the warning banner 'أُنشئت هذه المذكرة بإصدار أحدث من
 *   التطبيق. حدّث التطبيق لتعديلها.', no toolbar and no tools on the canvas (it can still be read,
 *   scrolled, zoomed, exported and played).
 *
 * LAYOUT (everything over one full-size PageCanvas; physical placement only)
 * - editorFrames (P13) with { screen: the editor box, insets: the safe area (physical), toolbarPos
 *   (a portrait phone falls back from left / right to top), barThickness, dock: calc open and docked
 *   on a regular window ? { side: 'left', width: 360 } : null } (the physical left in every language). It gives the
 *   toolbar slot (MovableToolbar), the dock rect (CalculatorDock) and the canvas contentInsets. A left
 *   toolbar next to a left dock sits at the dock's inner edge (ruling (f)).
 * - Compact windows: the docked calculator is a bottom panel (P24, 45 % of the height). The frames are
 *   computed for the area above it and the canvas keeps its height clear too.
 * - The docked panel runs the full height of the editor (top safe area inside it); the header buttons
 *   on its side move to its inner edge.
 * - EditorHeader: back at the reading-start top corner, the 'ed.actions' pill (pages, translate,
 *   share, more) at the other one. Translate opens TranslatePanel (src/notebook/translate), only when
 *   translation is available in this build (translationAvailable). On regular windows a TOP toolbar sits in that same row, between them
 *   (editorFrames headerReserve); on phones it keeps its own row under the header. PageCounter and ZoomPill sit in the footer band at the bottom corners (Figma 06;
 *   a bottom toolbar sits above that band, Figma 20).
 *
 * TOOLS: useToolPlugins (lasso, image action, shapes, snap, ruler, text). The toolbar's record slot is
 * the RecordButton wrapped in the 'ed.record' tour target (attached once, here). onImage opens the
 * image source sheet; the calculator button toggles settings.calc.open.
 *
 * RECORDING AND PLAYBACK: useEditorLifecycle (grace stop on unmount, recovery on open),
 * ContinueRecordingBanner (only for this notebook's recording paused by a leave), usePlaybackFlow
 * (recordings panel, player bar, the 'play' pointer tool and back).
 *
 * AUTO PAGE (core/pages/autoPage.ts): once the last page is a paper page with something on it, a blank
 * page with the same paper is added after it (no undo entry), so writing never runs out of pages.
 *
 * FIRST OPEN: SetupModal (tours.setup 'unseen'; backup through useEnableBackupFlow, its 'restore'
 * answer opens the restore screen), then EditorTour.
 *
 * OPEN TIME (PRD9): the canvas and the header render first; the calculator, the setup, the tour, the
 * recordings UI and the export sheet mount two frames later.
 */
import { useCallback, useEffect, useMemo, useRef, useState, type RefObject } from 'react';
import { ActivityIndicator, StyleSheet, View, useWindowDimensions, type LayoutChangeEvent } from 'react-native';

import { tr } from '@/lib/i18n';
import { useScreenInsets } from '@/lib/insets';
import { isRTL, row } from '@/lib/rtl';
import { shadow } from '@/lib/theme';
import { ContinueRecordingBanner } from '@/notebook/audio/ContinueRecordingBanner';
import { PlayerBar } from '@/notebook/audio/PlayerBar';
import { recorder } from '@/notebook/audio/recorder';
import { RecordButton } from '@/notebook/audio/RecordButton';
import { useRecordingLive } from '@/notebook/audio/useRecording';
import { RECORDINGS_BUTTON_ROOM, RECORDINGS_GAP, RecordingsButton } from '@/notebook/audio/RecordingsButton';
import { RecordingsPanel } from '@/notebook/audio/RecordingsPanel';
import { useEnableBackupFlow } from '@/notebook/backup/useEnableBackupFlow';
import { CALC_DOCK_WIDTH, CALC_PHONE_DOCK_FRACTION } from '@/notebook/calc/CalculatorPanel';
import { PageCanvas } from '@/notebook/canvas/PageCanvas';
import type { CanvasInput, PageCanvasHandle } from '@/notebook/contracts/canvas';
import { newId, type Id } from '@/notebook/core/model';
import { autoPageAfter, isBlankPaperPage, needsAutoPage } from '@/notebook/core/pages/autoPage';
import type { NotebookSession } from '@/notebook/core/session/types';
import { BAR, FRAME, barThickness, editorFrames, type DockSpec, type Insets, type Rect } from '@/notebook/core/toolbar/dock';
import { ExportSheet } from '@/notebook/export/ExportSheet';
import { goBackOr, openLibrary, openNotebookSettings, openPages } from '@/notebook/nav';
import { PagesPanel, usePanelWidth } from '@/notebook/pages/PagesScreen';
import { useNotebookSession, useNotebookSettings, usePage, useSessionSnapshot } from '@/notebook/store/hooks';
import { nbColors } from '@/notebook/theme';
import { MovableToolbar } from '@/notebook/toolbar/MovableToolbar';
import { useToolState } from '@/notebook/toolbar/toolState';
import { paperColorOf } from '@/notebook/tools/shapes/useShapeTool';
import { EditorTour } from '@/notebook/tours/EditorTour';
import { SetupModal } from '@/notebook/tours/SetupModal';
import { CircleButton } from '@/notebook/ui/CircleButton';
import { InfoBanner } from '@/notebook/ui/InfoBanner';
import { useIsCompact } from '@/notebook/ui/layout';
import { physicalBox, physicalLeft, physicalPadding, physicalRight, physicalSides } from '@/notebook/ui/physical';
import type { AnchorRect } from '@/notebook/ui/Popover';
import { useTourTarget } from '@/notebook/ui/tourTargets';
import { TranslatePanel } from '@/notebook/translate/TranslatePanel';
import { resetTranslate, toggleTranslate, useTranslateUi } from '@/notebook/translate/translateStore';
import { translationAvailable } from '@/notebook/translate/translator';

import { CalculatorDock } from './CalculatorDock';
import { EditorError } from './EditorError';
import { EditorHeader, HEADER_SIDE, headerReserve } from './EditorHeader';
import { EditorMoreMenu, type EditorMoreAction } from './EditorMoreMenu';
import { PageCounter } from './PageCounter';
import { useEditorLifecycle, type EditorLifecycle } from './useEditorLifecycle';
import { usePlaybackFlow } from './usePlaybackFlow';
import { useToolPlugins } from './useToolPlugins';
import { ZoomPill } from './ZoomPill';

/** Footer pills: distance from the canvas side edges (Figma 18) and their height. */
const FOOTER_SIDE = 18;
const FOOTER_PILL_H = 34;
/** Gap between the bottom chrome and the banners / player bar above it. */
const OVER_GAP = 12;
/** The spinner shows only when opening takes longer than this. */
const SPINNER_DELAY_MS = 400;

export interface EditorScreenProps {
  notebookId: Id | null;
}

export function EditorScreen({ notebookId }: EditorScreenProps) {
  const { session, error } = useNotebookSession(notebookId);
  const canvasRef = useRef<PageCanvasHandle>(null);
  const getCanvas = useCallback(() => canvasRef.current, []);
  const life = useEditorLifecycle(notebookId, session, getCanvas);

  if (!notebookId) return <EditorError kind="missing" />;
  if (error) return <EditorError kind={error} />;
  if (!session || session.id !== notebookId) return <EditorOpening />;
  return <EditorBody key={session.id} session={session} canvasRef={canvasRef} getCanvas={getCanvas} life={life} />;
}

// ===== opening

function EditorOpening() {
  const insets = useScreenInsets();
  const compact = useIsCompact();
  const size = compact ? 36 : 40;
  const [spinner, setSpinner] = useState(false);
  useEffect(() => {
    const t = setTimeout(() => setSpinner(true), SPINNER_DELAY_MS);
    return () => clearTimeout(t);
  }, []);
  const back = isRTL ? physicalRight(insets.right + HEADER_SIDE) : physicalLeft(insets.left + HEADER_SIDE);
  return (
    <View style={styles.root}>
      {spinner ? (
        <View style={styles.center} pointerEvents="none">
          <ActivityIndicator color={nbColors.accent} accessibilityLabel={tr('جارٍ فتح المذكرة', 'Opening the notebook')} />
        </View>
      ) : null}
      <View style={[styles.abs, { top: insets.top + (FRAME.header - size) / 2 }, back]}>
        <CircleButton
          icon="back"
          label={tr('رجوع', 'Back')}
          tone="clear"
          size={size}
          onPress={() => goBackOr(openLibrary)}
          style={[styles.round, { width: size, height: size, borderRadius: size / 2 }]}
        />
      </View>
    </View>
  );
}

// ===== the open notebook

interface EditorBodyProps {
  session: NotebookSession;
  canvasRef: RefObject<PageCanvasHandle | null>;
  getCanvas: () => PageCanvasHandle | null;
  life: EditorLifecycle;
}

function EditorBody({ session, canvasRef, getCanvas, life }: EditorBodyProps) {
  const [settings, setSettings] = useNotebookSettings();
  const snap = useSessionSnapshot(session);
  const { state: tools } = useToolState();
  const compact = useIsCompact();
  const safe = useScreenInsets();
  const win = useWindowDimensions();
  const readOnly = session.readOnly;
  const notebook = snap?.notebook ?? session.notebook;
  // Translation (header button, panel, «ترجمة» on selections): this build and system can translate.
  const canTranslate = useMemo(() => translationAvailable(), []);
  const translateUi = useTranslateUi();
  // The panel and the PDF text under the lasso belong to this notebook visit.
  useEffect(() => () => resetTranslate(), [session]);

  // ----- the editor box (the canvas fills it; every frame is in its coordinates)
  const [box, setBox] = useState<{ width: number; height: number } | null>(null);
  const onLayout = useCallback((e: LayoutChangeEvent) => {
    const { width, height } = e.nativeEvent.layout;
    setBox((b) => (b && b.width === width && b.height === height ? b : { width, height }));
  }, []);
  const W = box?.width ?? win.width;
  const H = box?.height ?? win.height;
  // The pages panel (tablets) is docked on the physical right edge, at the sidebar's width, so the
  // student writes with it open: the frames below are laid out on the screen without it and the page
  // area keeps clear of it. The pages button toggles it (settings.pagesPinned, kept between visits).
  const pagesPanelW = usePanelWidth();
  const pagesPinned = settings.pagesPinned && !compact;
  const railW = pagesPinned ? pagesPanelW + safe.right : 0;

  // ----- frames (physical)
  const insets: Insets = useMemo(
    () => ({ top: safe.top, bottom: safe.bottom, left: safe.left, right: safe.right }),
    [safe.top, safe.bottom, safe.left, safe.right],
  );
  const calcOpen = settings.calc.open;
  const calcDocked = settings.calc.docked;
  const phoneDock = compact && calcOpen && calcDocked;
  const panelH = phoneDock ? Math.round(H * CALC_PHONE_DOCK_FRACTION) : 0;
  const dockSpec: DockSpec | null = useMemo(
    () => (calcOpen && calcDocked && !compact ? { side: 'left', width: CALC_DOCK_WIDTH } : null),
    [calcOpen, calcDocked, compact],
  );
  const frameScreen = useMemo(() => ({ width: W - railW, height: H - panelH }), [W, railW, H, panelH]);
  // Tablets: a top toolbar goes into the header row, between the back button and the actions pill.
  const headerRoom = useMemo(() => {
    if (compact || readOnly) return null;
    const r = headerReserve(40, canTranslate);
    return isRTL ? { left: r.end, right: r.start } : { left: r.start, right: r.end };
  }, [compact, readOnly, canTranslate]);
  const frameInsets: Insets = useMemo(() => {
    const i = phoneDock ? { ...insets, bottom: 0 } : insets;
    // The strip covers the right safe inset itself.
    return pagesPinned ? { ...i, right: 0 } : i;
  }, [phoneDock, insets, pagesPinned]);
  const frames = useMemo(
    () =>
      editorFrames({
        screen: frameScreen,
        insets: frameInsets,
        toolbarPos: readOnly ? 'top' : settings.toolbarPos,
        barThickness: readOnly ? 0 : barThickness(compact ? BAR.compactButton : BAR.button),
        dock: dockSpec,
        headerReserve: headerRoom,
      }),
    [frameScreen, frameInsets, readOnly, settings.toolbarPos, compact, dockSpec, headerRoom],
  );

  /** Distance from the box bottom to the bottom of the footer band (the pills sit in it). */
  const footerBase = phoneDock ? panelH : insets.bottom;
  const footerBottom = footerBase + (FRAME.footer - FOOTER_PILL_H) / 2;
  /** Banners and the player bar sit above the footer band, or above a bottom toolbar. */
  const overBottom =
    (frames.pos === 'bottom' && !readOnly ? H - frames.toolbar.y : footerBase + FRAME.footer) + OVER_GAP;

  // Read-only banner (measured, so the page starts under it).
  const [bannerH, setBannerH] = useState(0);
  const playback = usePlaybackFlow(session);
  /** The player bar's height: a 'continue recording' banner sits above an open bar, not under it. */
  const [playerH, setPlayerH] = useState(0);
  // Room the open player bar takes over the page, with its tip: the tallest it has been, so the page
  // does not jump back down when the tip goes after the first play-from.
  const [playerRoom, setPlayerRoom] = useState(0);
  const onPlayerLayout = useCallback((e: LayoutChangeEvent) => {
    const h = Math.round(e.nativeEvent.layout.height);
    setPlayerH(h);
    setPlayerRoom((r) => Math.max(r, h));
  }, []);
  const contentInsets = useMemo(() => {
    const c = frames.canvasInsets;
    const base = c.bottom + panelH;
    // While the player is open, the end of the last page can scroll up above the bar and its tip,
    // so the writing there can still be tapped to play from it.
    const player = playback.barOpen && playerRoom > 0 ? overBottom + playerRoom + OVER_GAP : 0;
    return {
      top: c.top + (readOnly && bannerH > 0 ? bannerH + OVER_GAP : 0),
      bottom: Math.max(base, player),
      left: c.left,
      right: c.right + railW,
    };
  }, [frames.canvasInsets, readOnly, bannerH, panelH, railW, overBottom, playback.barOpen, playerRoom]);

  const dockLeft = !!frames.dock && frames.dock.x === 0;
  const dockRight = !!frames.dock && frames.dock.x > 0;
  /** Physical offsets of the page area's side edges (the dock's inner edge, or the safe inset). */
  const sideLeft = dockLeft && frames.dock ? frames.dock.width : insets.left;
  const sideRight = railW > 0 ? railW : dockRight && frames.dock ? frames.dock.width : insets.right;
  const dockFrame: Rect | null = useMemo(() => {
    if (phoneDock) return { x: 0, y: H - panelH, width: W, height: panelH };
    if (!frames.dock) return null;
    // Full height: from the very top of the editor to the bottom.
    return { x: frames.dock.x, y: 0, width: frames.dock.width, height: H };
  }, [phoneDock, H, W, panelH, frames.dock]);
  const dockPad = phoneDock
    ? { bottom: insets.bottom, left: insets.left, right: insets.right }
    : { top: insets.top, bottom: insets.bottom, left: dockLeft ? insets.left : 0, right: dockRight ? insets.right : 0 };

  const overSides = physicalSides(frames.canvasInsets.left + (compact ? 12 : 32), frames.canvasInsets.right + railW + (compact ? 12 : 32));

  // ----- page and zoom
  const [page, setPage] = useState<{ index: number; id: Id | null }>({ index: 0, id: notebook.pageIds[0] ?? null });
  const [scale, setScale] = useState(1);
  const notePage = life.notePage;
  const onPageChange = useCallback(
    (index: number, pageId: Id) => {
      setPage((p) => (p.index === index && p.id === pageId ? p : { index, id: pageId }));
      notePage(pageId);
    },
    [notePage],
  );
  const onZoomChange = useCallback((s: number) => setScale(s), []);
  // The page on screen is followed by its id: a page added, duplicated or deleted before it moves it to
  // another index without the canvas always reporting a new one (the counter said '2 / 4' while the
  // pages panel marked page 3). The reported index is only the fallback for a page that is gone.
  const liveIndex = page.id ? notebook.pageIds.indexOf(page.id) : -1;
  const pageIndex = liveIndex >= 0 ? liveIndex : Math.min(page.index, Math.max(0, notebook.pageIds.length - 1));
  const currentPage = usePage(session, page.id);
  const paperColor = paperColorOf(currentPage);

  // ----- auto page: writing on the last paper page adds the next page
  const lastId = notebook.pageIds[notebook.pageIds.length - 1] ?? null;
  const lastPage = usePage(session, lastId);
  /** The last page is the empty next page, which no count includes (core/pages/autoPage.ts). */
  const lastBlank = !!lastPage && lastPage.id === lastId && isBlankPaperPage(lastPage);
  useEffect(() => {
    if (readOnly || !lastPage || lastPage.id !== lastId || !needsAutoPage(lastPage)) return;
    const ids = session.notebook.pageIds;
    if (ids[ids.length - 1] !== lastPage.id) return;
    session.insertPages(ids.length, [autoPageAfter(lastPage, newId())], { history: false });
  }, [readOnly, session, lastPage, lastId]);

  // ----- tools
  const editorTools = useToolPlugins(session, getCanvas, settings.hand, { rulerHintTop: contentInsets.top + 12 });
  const canvasInput: CanvasInput = useMemo(
    () => ({
      input: settings.input,
      fingerDraws: settings.fingerDraws,
      hand: settings.hand,
      pencilDoubleTap: settings.pencilDoubleTap,
      pencilSqueeze: settings.pencilSqueeze,
      // Hold-to-snap was removed: a pen stroke always stays as drawn.
      shapeSnap: false,
    }),
    [settings.input, settings.fingerDraws, settings.hand, settings.pencilDoubleTap, settings.pencilSqueeze],
  );
  const onUndo = useCallback(() => {
    if (!session.readOnly) session.undo();
  }, [session]);
  const onRedo = useCallback(() => {
    if (!session.readOnly) session.redo();
  }, [session]);
  const onToggleCalc = useCallback(() => setSettings((s) => ({ calc: { open: !s.calc.open } })), [setSettings]);
  const recordTarget = useTourTarget('ed.record');
  // The recordings open from a button beside the mic, once the notebook has one (not from the ⋮ menu).
  const recCount = notebook.recordings.length;
  const barVertical = frames.pos === 'left' || frames.pos === 'right';
  const { panelOpen, openPanel, closePanel } = playback;
  const toggleRecordings = useCallback(() => (panelOpen ? closePanel() : openPanel()), [panelOpen, openPanel, closePanel]);
  // The slot's real length along the bar: the recording pill (timer, pause, stop) is far longer than
  // the mic the toolbar's layout assumes.
  const [measuredSlot, setMeasuredSlot] = useState(0);
  const onRecordSlotLayout = useCallback(
    (e: LayoutChangeEvent) => {
      const { width, height } = e.nativeEvent.layout;
      setMeasuredSlot(Math.ceil(barVertical ? height : width));
    },
    [barVertical],
  );
  const recordSlot = useMemo(
    () => (
      <View style={[styles.recordSlot, { flexDirection: barVertical ? 'column' : row }]} onLayout={onRecordSlotLayout}>
        <View ref={recordTarget} collapsable={false}>
          <RecordButton session={session} />
        </View>
        {recCount > 0 && !readOnly ? <RecordingsButton count={recCount} open={panelOpen} onPress={toggleRecordings} /> : null}
      </View>
    ),
    [recordTarget, session, barVertical, recCount, readOnly, panelOpen, toggleRecordings, onRecordSlotLayout],
  );
  /**
   * Length of the record slot along the bar, for the toolbar's layout. On phones, while this notebook
   * records, the measured pill: the bar then shrinks its buttons, or leaves out undo and redo, to stay
   * on screen (it used to run past both edges of a 411 pt phone). Tablets keep the fixed length.
   */
  const recLive = useRecordingLive(session.id);
  const idleSlotLength = BAR.record + (recCount > 0 && !readOnly ? RECORDINGS_BUTTON_ROOM : 0);
  const phoneRecording = compact && recLive && !readOnly;
  const recordSlotLength = phoneRecording ? Math.max(idleSlotLength, measuredSlot) : idleSlotLength;

  // ----- header actions
  const [exportOpen, setExportOpen] = useState(false);
  const [more, setMore] = useState<AnchorRect | null>(null);
  const flushNow = life.flushNow;
  const onBack = useCallback(() => {
    flushNow();
    goBackOr(openLibrary);
  }, [flushNow]);
  const onPages = useCallback(() => {
    // Tablets: show or hide the docked panel; phones: the sidebar over the notebook.
    if (!compact) setSettings((s) => ({ pagesPinned: !s.pagesPinned }));
    else openPages(session.id, { current: page.id ?? undefined });
  }, [compact, setSettings, session, page.id]);
  // The ⋮ button closes the recordings panel and opens the menu (they never stack).
  const onMore = useCallback(
    (a: AnchorRect | null) => {
      closePanel();
      setMore(a);
    },
    [closePanel],
  );
  const onUnpinPages = useCallback(() => setSettings({ pagesPinned: false }), [setSettings]);
  const onMoreAction = useCallback(
    (a: EditorMoreAction) => {
      if (a === 'settings') openNotebookSettings();
      else if (a === 'addPage' && !session.readOnly) {
        const id = session.addPage(page.id ?? 'end');
        // Once the canvas has laid the new page out, go there (useEditorLifecycle's onJump scrolls).
        setTimeout(() => session.requestJump(id), 60);
      }
    },
    [session, page.id],
  );

  // ----- deferred panels (PRD9 open time: the first page first)
  const [panelsReady, setPanelsReady] = useState(false);
  useEffect(() => {
    let second = 0;
    const first = requestAnimationFrame(() => {
      second = requestAnimationFrame(() => setPanelsReady(true));
    });
    return () => {
      cancelAnimationFrame(first);
      cancelAnimationFrame(second);
    };
  }, []);
  const [setupDone, setSetupDone] = useState(false);
  const onSetupDone = useCallback(() => setSetupDone(true), []);
  const onTourDone = useCallback(() => {}, []);
  const backupFlow = useEnableBackupFlow();

  const counterPlace = isRTL ? physicalRight(sideRight + FOOTER_SIDE) : physicalLeft(sideLeft + FOOTER_SIDE);
  const zoomPlace = isRTL ? physicalLeft(sideLeft + FOOTER_SIDE) : physicalRight(sideRight + FOOTER_SIDE);
  const panelPlace = compact
    ? [{ top: contentInsets.top + 8, maxHeight: Math.max(160, H * 0.5) }, physicalSides(insets.left + 12, insets.right + 12)]
    : [
        { top: contentInsets.top + 10, maxHeight: Math.max(200, H - contentInsets.top - overBottom - (playback.barOpen ? 120 : 20)) },
        isRTL ? physicalLeft(frames.canvasInsets.left + 16) : physicalRight(frames.canvasInsets.right + railW + 16),
      ];

  return (
    <View style={styles.root} onLayout={onLayout}>
      <View style={StyleSheet.absoluteFill}>
        <PageCanvas
          ref={canvasRef}
          session={session}
          tools={tools}
          input={canvasInput}
          recMark={editorTools.recMark}
          playback={playback.playback}
          toolHandlers={editorTools.toolHandlers}
          onPlayFrom={playback.onPlayFrom}
          onUndo={onUndo}
          onRedo={onRedo}
          onPageChange={onPageChange}
          onZoomChange={onZoomChange}
          onPencilAction={editorTools.onPencilAction}
          overlays={editorTools.overlays}
          contentInsets={contentInsets}
        />
      </View>

      {readOnly ? (
        <View
          style={[styles.abs, { top: insets.top + FRAME.header }, physicalSides(sideLeft + 16, sideRight + 16)]}
          onLayout={(e) => setBannerH(Math.round(e.nativeEvent.layout.height))}>
          <InfoBanner
            tone="warn"
            icon="lock"
            text={tr(
              'أُنشئت هذه المذكرة بإصدار أحدث من التطبيق. حدّث التطبيق لتعديلها.',
              'This notebook was made with a newer version of the app. Update the app to edit it.',
            )}
          />
        </View>
      ) : null}

      <PageCounter
        index={pageIndex}
        count={notebook.pageIds.length}
        lastBlank={lastBlank}
        onPress={onPages}
        style={[styles.abs, { bottom: footerBottom }, counterPlace]}
      />
      <ZoomPill scale={scale} onReset={() => canvasRef.current?.zoomTo(1)} style={[styles.abs, { bottom: footerBottom }, zoomPlace]} />

      {panelsReady ? (
        <View
          style={[styles.abs, { bottom: overBottom + (playback.barOpen && playerH > 0 ? playerH + OVER_GAP : 0) }, overSides]}
          pointerEvents="box-none">
          <ContinueRecordingBanner notebookId={session.id} onContinue={() => recorder.resume()} onFinish={() => recorder.stop()} />
        </View>
      ) : null}

      {panelsReady && playback.barOpen ? (
        <View
          style={[styles.abs, styles.playerRow, { bottom: overBottom }, overSides]}
          pointerEvents="box-none"
          onLayout={onPlayerLayout}>
          <PlayerBar
            onPointer={playback.onPointer}
            pointerActive={playback.pointerActive}
            onClose={playback.onCloseBar}
            session={session}
          />
        </View>
      ) : null}

      {panelsReady && playback.panelOpen ? (
        <View style={[styles.abs, ...panelPlace]} pointerEvents="box-none">
          <RecordingsPanel session={session} onLoad={playback.onLoad} onClose={playback.closePanel} style={styles.fill} />
        </View>
      ) : null}

      {panelsReady && calcOpen && calcDocked ? <CalculatorDock frame={dockFrame} pad={dockPad} /> : null}

      {pagesPinned ? (
        <View style={[styles.pagesDock, { width: railW, paddingTop: insets.top }, physicalPadding(0, insets.right), physicalRight(0)]}>
          <PagesPanel session={session} currentId={page.id} onClose={onUnpinPages} docked />
        </View>
      ) : null}

      {readOnly ? null : (
        <View style={[styles.abs, physicalBox(0, 0, frameScreen.width, frameScreen.height)]} pointerEvents="box-none">
          <MovableToolbar
            pos={frames.pos}
            frame={frames.toolbar}
            screen={frameScreen}
            insets={frameInsets}
            dock={dockSpec}
            onUndo={onUndo}
            onRedo={onRedo}
            canUndo={snap?.canUndo ?? false}
            canRedo={snap?.canRedo ?? false}
            calcOpen={calcOpen}
            onToggleCalc={onToggleCalc}
            recordSlot={recordSlot}
            recordSlotLength={recordSlotLength}
            dropUndoToFit={phoneRecording}
            onImage={editorTools.openImage}
            paperColor={paperColor}
            compact={compact}
            hand={settings.hand}
          />
        </View>
      )}

      {panelsReady && calcOpen && !calcDocked ? <CalculatorDock frame={null} /> : null}

      {panelsReady && canTranslate && translateUi.open ? <TranslatePanel session={session} getCanvas={getCanvas} /> : null}

      <EditorHeader
        top={insets.top + (FRAME.header - (compact ? 36 : 40)) / 2}
        left={sideLeft}
        right={sideRight}
        onBack={onBack}
        onPages={onPages}
        onShare={() => setExportOpen(true)}
        translateOpen={translateUi.open}
        onTranslate={canTranslate ? toggleTranslate : undefined}
        onMore={onMore}
      />

      {editorTools.sheets}
      <EditorMoreMenu
        visible={!!more}
        anchor={more}
        onClose={() => setMore(null)}
        onAction={onMoreAction}
        readOnly={readOnly}
      />
      {panelsReady ? (
        <ExportSheet visible={exportOpen} session={session} currentIndex={pageIndex} onClose={() => setExportOpen(false)} />
      ) : null}
      {panelsReady ? <SetupModal onDone={onSetupDone} enableBackup={backupFlow.start} backupUi={backupFlow.ui} isTablet={!compact} /> : null}
      {panelsReady && !readOnly ? (
        <EditorTour onDone={onTourDone} enabled={setupDone && !exportOpen && !more && !playback.panelOpen} />
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: nbColors.canvas, overflow: 'hidden' },
  abs: { position: 'absolute' },
  center: { position: 'absolute', top: 0, bottom: 0, left: 0, right: 0, alignItems: 'center', justifyContent: 'center' },
  round: { backgroundColor: nbColors.surface, ...shadow },
  playerRow: { alignItems: 'center' },
  recordSlot: { alignItems: 'center', gap: RECORDINGS_GAP },
  pagesDock: {
    position: 'absolute',
    top: 0,
    bottom: 0,
    backgroundColor: nbColors.bg,
    shadowColor: '#1B2533',
    shadowOpacity: 0.12,
    shadowRadius: 16,
    shadowOffset: { width: 0, height: 0 },
    elevation: 8,
  },
  fill: { flexShrink: 1 },
});
