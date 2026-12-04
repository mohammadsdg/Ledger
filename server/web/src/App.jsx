import { useEffect, useMemo, useRef, useState } from "react";
import dayjs from "dayjs";
import {
  Add,
  CalendarMonth,
  Check,
  ChevronLeft,
  ChevronRight,
  Close,
  DeleteOutline,
  EventRepeat,
  Logout,
  Menu,
  NotificationsNone,
  RadioButtonUnchecked,
  Star,
  StarBorder,
  Sunny,
  TaskAlt,
  WbSunnyOutlined,
  ImageOutlined,
  NotificationsActive,
  Search,
  DragHandle,
} from "@mui/icons-material";
import {
  Alert,
  Button,
  Checkbox,
  CircularProgress,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  IconButton,
  MenuItem,
  Select,
  Snackbar,
  TextField,
  ToggleButton,
  ToggleButtonGroup,
  Tooltip,
  Menu as ActionMenu,
  Divider,
} from "@mui/material";
import { DateCalendar, TimeClock } from "@mui/x-date-pickers";
import { isTaskInView, sortTasks, moveTask } from "./taskViews.mjs";
import { readNavigation } from "./navigation.mjs";
import { moveStep, sortSteps } from "./steps.mjs";
import {
  emptyState,
  normalizeState,
  readCachedState,
  readOutbox,
  removeCachedState,
  removeOutbox,
  writeCachedState,
  writeOutbox,
} from "./offlineState.mjs";
import {
  formatJalali,
  formatReminderTime,
  moment,
  setReminderPeriod,
  toStorageDate,
} from "./dates.mjs";

import CalendarPanel from "./CalendarPanel";
import { background } from "./backgrounds";
import SortableList from "./SortableList";
import useLongPress from "./useLongPress";

const API = "/api";
const AUTH_CACHE_KEY = "ledger-offline-auth-v1";
const todayKey = () => dayjs().format("YYYY-MM-DD");
const SYSTEM_IDS = new Set(["all"]);
const makeId = () => crypto.randomUUID();
const nowISO = () => new Date().toISOString();

async function request(path, options = {}) {
  const response = await fetch(`${API}${path}`, options);
  if (response.status === 401)
    throw Object.assign(new Error("Please sign in again"), {
      unauthorized: true,
    });
  if (!response.ok) {
    const body = await response.json().catch(() => ({}));
    throw Object.assign(
      new Error(body.error || `Request failed (${response.status})`),
      { status: response.status },
    );
  }
  return response.status === 204 ? null : response.json();
}

function Login({ onLogin }) {
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  async function submit(event) {
    event.preventDefault();
    setBusy(true);
    setError("");
    try {
      const response = await fetch(`${API}/auth/login`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ password }),
      });
      const body = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(body.error || "Could not sign in");
      localStorage.setItem(AUTH_CACHE_KEY, "1");
      onLogin();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <main className="loginPage">
      <form className="loginCard" onSubmit={submit}>
        <h1>Ledger</h1>
        <TextField
          autoFocus
          fullWidth
          type="password"
          label="Password"
          autoComplete="current-password"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Escape") setPassword("");
          }}
        />
        <Button
          fullWidth
          variant="contained"
          type="submit"
          disabled={busy || !password}
        >
          {busy ? <CircularProgress size={22} /> : "Sign in"}
        </Button>
        {error && <Alert severity="error">{error}</Alert>}
      </form>
    </main>
  );
}

const views = [
  { id: "today", label: "My Day", icon: WbSunnyOutlined },
  { id: "calendar", label: "Calendar", icon: CalendarMonth },
  { id: "important", label: "Important", icon: StarBorder },
  { id: "planned", label: "Planned", icon: CalendarMonth },
  { id: "all", label: "All tasks", icon: TaskAlt },
];

function ListLink({ list, count, active, onSelect, onMenu }) {
  const press = useLongPress((event) => onMenu(event, list), false, false);
  return (
    <div
      className={`navItem listNav ${active ? "active" : ""}`}
      {...press}
      onContextMenu={(event) => {
        event.preventDefault();
        onMenu(event, list);
      }}
    >
      <button
        aria-current={active ? "page" : undefined}
        onClick={() => onSelect(list.id)}
        onKeyDown={(event) => {
          if (
            event.key === "ContextMenu" ||
            (event.shiftKey && event.key === "F10")
          ) {
            event.preventDefault();
            onMenu(event, list);
          }
        }}
      >
        <span className="listDot" />
        <span>{list.name}</span>
        <b>{count || ""}</b>
      </button>
    </div>
  );
}

function Sidebar({
  view,
  onSelectView,
  lists,
  counts,
  onNewList,
  onListMenu,
  mobileOpen,
  closeMobile,
  onLogout,
  onResizeStart,
  notificationsReady,
  onEnableNotifications,
}) {
  const sidebar = useRef(null);
  useEffect(() => {
    if (!mobileOpen) return;
    const previous = document.activeElement;
    sidebar.current?.querySelector(".closeNavigation")?.focus();
    return () => {
      if (previous?.isConnected) previous.focus();
    };
  }, [mobileOpen]);

  function keepFocusInMenu(event) {
    if (!mobileOpen || event.key !== "Tab") return;
    const buttons = [
      ...sidebar.current.querySelectorAll("button:not(:disabled)"),
    ].filter((button) => button.getClientRects().length);
    const first = buttons[0],
      last = buttons.at(-1);
    if (event.shiftKey && document.activeElement === first) {
      event.preventDefault();
      last?.focus();
    } else if (!event.shiftKey && document.activeElement === last) {
      event.preventDefault();
      first?.focus();
    }
  }
  return (
    <>
      {mobileOpen && (
        <button
          className="scrim"
          aria-label="Close navigation"
          onClick={closeMobile}
        />
      )}
      <aside
        ref={sidebar}
        className={`sidebar ${mobileOpen ? "open" : ""}`}
        aria-label="Navigation"
        onKeyDown={keepFocusInMenu}
      >
        <div className="brand">
          <div className="logoMark small">§</div>
          <span>Ledger</span>
          <IconButton size="small" onClick={onLogout} aria-label="Log out">
            <Logout fontSize="small" />
          </IconButton>
          <IconButton
            className="closeNavigation"
            aria-label="Back to tasks"
            onClick={closeMobile}
          >
            <Close />
          </IconButton>
        </div>
        <nav aria-label="Task views">
          {views.map(({ id, label, icon: Icon }) => (
            <button
              key={id}
              className={`navItem ${view === id ? "active" : ""}`}
              aria-current={view === id ? "page" : undefined}
              onClick={() => onSelectView(id)}
            >
              <Icon fontSize="small" />
              <span>{label}</span>
              {counts[id] > 0 && <b>{counts[id]}</b>}
            </button>
          ))}
        </nav>
        <div className="listHeading">
          <span>Lists</span>
          <IconButton size="small" aria-label="New list" onClick={onNewList}>
            <Add fontSize="small" />
          </IconButton>
        </div>
        <nav className="customLists" aria-label="Your lists">
          {lists
            .filter((list) => !SYSTEM_IDS.has(list.id))
            .map((list) => (
              <ListLink
                key={list.id}
                list={list}
                count={counts[list.id]}
                active={view === list.id}
                onSelect={onSelectView}
                onMenu={onListMenu}
              />
            ))}
        </nav>
        <div className="sidebarExtras">
          <button className="navItem" onClick={onEnableNotifications}>
            <NotificationsActive fontSize="small" />
            <span>
              {notificationsReady ? "Notifications on" : "Enable notifications"}
            </span>
          </button>
        </div>
        <div
          className="sidebarResizeHandle"
          aria-hidden="true"
          onPointerDown={onResizeStart}
        />
      </aside>
    </>
  );
}

function TaskRow({
  task,
  listName,
  currentDay,
  onOpen,
  onToggleDone,
  onToggleImportant,
  onContextMenu,
  drag,
}) {
  const press = useLongPress(
    (event) => onContextMenu(event, task),
    drag?.isDragging,
  );
  const missedMyDay = task.myDay && task.myDay < currentDay && !task.done;
  const missedLabel =
    missedMyDay && dayjs(currentDay).diff(dayjs(task.myDay), "day") === 1
      ? "Yesterday"
      : "Missed My Day";
  return (
    <article
      ref={drag?.ref}
      style={drag?.style}
      {...press}
      className={`taskRow ${task.done ? "completed" : ""} ${drag?.isDragging ? "dragging" : ""}`}
      onClick={() => onOpen(task.id)}
      onContextMenu={(event) => {
        event.preventDefault();
        onContextMenu(event, task);
      }}
      onKeyDown={(event) => {
        if (
          event.key === "ContextMenu" ||
          (event.shiftKey && event.key === "F10")
        ) {
          event.preventDefault();
          onContextMenu(event, task);
        }
      }}
    >
      <IconButton
        className="checkButton"
        aria-label={task.done ? "Mark incomplete" : "Mark complete"}
        onClick={(event) => {
          event.stopPropagation();
          onToggleDone(task);
        }}
      >
        {task.done ? <Check /> : <RadioButtonUnchecked />}
      </IconButton>
      <div
        {...drag?.attributes}
        {...drag?.listeners}
        className="taskCopy"
        role="button"
        tabIndex={0}
        aria-label={`Open ${task.title}`}
        onKeyDown={(event) => {
          drag?.listeners?.onKeyDown?.(event);
          if (!event.defaultPrevented && event.key === "Enter") {
            event.preventDefault();
            event.stopPropagation();
            onOpen(task.id);
          }
        }}
      >
        <span className="taskTitle">{task.title}</span>
        <span className="taskMeta">
          {task.dueDate && (
            <i className="dueBadge">
              <CalendarMonth fontSize="inherit" /> Due{" "}
              {formatJalali(task.dueDate, "jD jMMMM jYYYY")}
            </i>
          )}
          {listName && <i>{listName}</i>}
          {task.myDay === currentDay && (
            <i>
              <Sunny fontSize="inherit" /> My Day
            </i>
          )}
          {missedMyDay && (
            <i className="missed">
              <Sunny fontSize="inherit" /> {missedLabel}
            </i>
          )}
          {task.steps?.length > 0 && (
            <i>
              {task.steps.filter((s) => s.done).length}/{task.steps.length}{" "}
              steps
            </i>
          )}
        </span>
      </div>
      <Tooltip
        title={task.important ? "Remove from Important" : "Mark important"}
      >
        <IconButton
          className="starButton"
          aria-label={
            task.important ? "Remove from Important" : "Mark important"
          }
          onClick={(event) => {
            event.stopPropagation();
            onToggleImportant(task);
          }}
        >
          {task.important ? <Star /> : <StarBorder />}
        </IconButton>
      </Tooltip>
    </article>
  );
}

function ReminderControl({ taskId, value, notificationsReady, onSave }) {
  const [open, setOpen] = useState(false);
  const [step, setStep] = useState("date");
  const [date, setDate] = useState(moment());
  const [time, setTime] = useState(moment().add(1, "hour").startOf("hour"));
  const [error, setError] = useState("");

  useEffect(() => {
    const syncWithHistory = (event) => {
      const isThisReminder =
        event.state?.layer === "reminder" && event.state?.taskId === taskId;
      setOpen(isThisReminder);
      if (!isThisReminder) setStep("date");
    };
    addEventListener("popstate", syncWithHistory);
    return () => removeEventListener("popstate", syncWithHistory);
  }, [taskId]);

  function openReminder() {
    const saved = value ? moment(value) : null;
    const nextTime = saved || moment().add(1, "hour").startOf("hour");
    setDate(saved || moment());
    setTime(nextTime);
    setStep("date");
    setError("");
    history.pushState(
      { ...history.state, ledger: true, layer: "reminder", taskId },
      "",
    );
    setOpen(true);
  }

  function closeReminder() {
    if (history.state?.layer === "reminder" && history.state?.taskId === taskId)
      history.back();
    else setOpen(false);
  }

  async function saveReminder() {
    const reminder = date
      .clone()
      .hour(time.hour())
      .minute(time.minute())
      .second(0)
      .millisecond(0);
    if (!reminder.isAfter(moment())) {
      setError("Choose a time in the future.");
      return;
    }
    if (await onSave(reminder)) closeReminder();
  }

  async function removeReminder() {
    if (await onSave(null)) closeReminder();
  }

  const reminderLabel =
    value && moment(value).isValid()
      ? `${formatJalali(value)} · ${formatReminderTime(value)}`
      : null;

  return (
    <>
      <button
        type="button"
        className={`reminderRow ${value ? "hasValue" : ""}`}
        onClick={openReminder}
      >
        <span className={`reminderIcon ${notificationsReady ? "ready" : ""}`}>
          <NotificationsNone />
        </span>
        <span className="reminderCopy">
          <strong>Remind me</strong>
          {reminderLabel && <small>{reminderLabel}</small>}
        </span>
        <ChevronRight className="reminderChevron" />
      </button>
      <Dialog
        className="reminderDialog"
        open={open}
        onClose={closeReminder}
        fullWidth
        maxWidth="xs"
      >
        <DialogTitle>Set a reminder</DialogTitle>
        <DialogContent dividers>
          <div className="reminderSteps" aria-label="Reminder setup progress">
            <span className={step === "date" ? "active" : "done"}>
              <b>1</b> Date
            </span>
            <span className={step === "time" ? "active" : ""}>
              <b>2</b> Time
            </span>
          </div>
          {step === "date" ? (
            <div className="reminderPicker">
              <DateCalendar
                value={date}
                onChange={(next) => next && setDate(next)}
                disablePast
                sx={{ width: "100%", maxWidth: 320 }}
              />
            </div>
          ) : (
            <>
              <div className="reminderDateSummary">
                <CalendarMonth />
                <span>{formatJalali(date)}</span>
                <Button size="small" onClick={() => setStep("date")}>
                  Change
                </Button>
              </div>
              <div className="reminderTimePreview" aria-live="polite">
                <strong>{formatReminderTime(time)}</strong>
              </div>
              <ToggleButtonGroup
                className="reminderPeriod"
                size="small"
                exclusive
                value={time.hour() < 12 ? "AM" : "PM"}
                onChange={(_event, period) => {
                  if (period)
                    setTime((current) => setReminderPeriod(current, period));
                }}
                aria-label="Reminder time period"
              >
                <ToggleButton value="AM" aria-label="AM">
                  AM
                </ToggleButton>
                <ToggleButton value="PM" aria-label="PM">
                  PM
                </ToggleButton>
              </ToggleButtonGroup>
              <div className="reminderPicker timePicker">
                <TimeClock
                  value={time}
                  onChange={(next) => next && setTime(next)}
                  views={["hours", "minutes"]}
                  minutesStep={5}
                  ampm
                  sx={{ width: "100%", maxWidth: 320 }}
                />
              </div>
            </>
          )}
          {error && <p className="reminderError">{error}</p>}
        </DialogContent>
        <DialogActions className="reminderActions">
          {value && (
            <Button color="error" onClick={removeReminder}>
              Remove
            </Button>
          )}
          <span />
          <Button
            onClick={
              step === "date"
                ? closeReminder
                : () => {
                    setError("");
                    setStep("date");
                  }
            }
          >
            {step === "date" ? "Cancel" : "Back"}
          </Button>
          <Button
            variant="contained"
            onClick={() => {
              setError("");
              step === "date" ? setStep("time") : saveReminder();
            }}
          >
            {step === "date" ? "Choose time" : "Save reminder"}
          </Button>
        </DialogActions>
      </Dialog>
    </>
  );
}

function DueDateControl({ taskId, value, onSave }) {
  const [open, setOpen] = useState(false);
  const [date, setDate] = useState(moment());

  useEffect(() => {
    const syncWithHistory = (event) =>
      setOpen(
        event.state?.layer === "due-date" && event.state?.taskId === taskId,
      );
    addEventListener("popstate", syncWithHistory);
    return () => removeEventListener("popstate", syncWithHistory);
  }, [taskId]);

  function openDueDate() {
    setDate(value ? moment(value, "YYYY-MM-DD") : moment());
    history.pushState(
      { ...history.state, ledger: true, layer: "due-date", taskId },
      "",
    );
    setOpen(true);
  }

  function closeDueDate() {
    if (history.state?.layer === "due-date" && history.state?.taskId === taskId)
      history.back();
    else setOpen(false);
  }

  async function saveDueDate() {
    await onSave(toStorageDate(date));
    closeDueDate();
  }

  async function removeDueDate() {
    await onSave(null);
    closeDueDate();
  }

  const dueDateLabel =
    value && moment(value, "YYYY-MM-DD", true).isValid()
      ? formatJalali(moment(value, "YYYY-MM-DD"))
      : null;

  return (
    <>
      <button
        type="button"
        className={`reminderRow dueDateRow ${value ? "hasValue" : ""}`}
        onClick={openDueDate}
      >
        <span className="reminderIcon">
          <CalendarMonth />
        </span>
        <span className="reminderCopy">
          <strong>Due date</strong>
          {dueDateLabel && <small>{dueDateLabel}</small>}
        </span>
        <ChevronRight className="reminderChevron" />
      </button>
      <Dialog
        className="reminderDialog dueDateDialog"
        open={open}
        onClose={closeDueDate}
        fullWidth
        maxWidth="xs"
      >
        <DialogTitle>Set a due date</DialogTitle>
        <DialogContent dividers>
          <div className="dueDateHeading">
            <CalendarMonth />
            <span>{formatJalali(date)}</span>
          </div>
          <div className="reminderPicker dueDatePicker">
            <DateCalendar
              value={date}
              onChange={(next) => next && setDate(next)}
              sx={{ width: "100%", maxWidth: 320 }}
            />
          </div>
        </DialogContent>
        <DialogActions className="reminderActions">
          {value && (
            <Button color="error" onClick={removeDueDate}>
              Remove
            </Button>
          )}
          <span />
          <Button onClick={closeDueDate}>Cancel</Button>
          <Button variant="contained" onClick={saveDueDate}>
            Save date
          </Button>
        </DialogActions>
      </Dialog>
    </>
  );
}

function StepRow({ step, onPatch, onDelete, drag }) {
  const [title, setTitle] = useState(step.title);
  const cancelling = useRef(false);
  useEffect(() => setTitle(step.title), [step.title]);

  function save() {
    if (cancelling.current) {
      cancelling.current = false;
      return;
    }
    const clean = title.trim();
    if (clean && clean !== step.title) onPatch(step.id, { title: clean });
    else setTitle(step.title);
  }

  return (
    <div
      ref={drag?.ref}
      style={drag?.style}
      className={`stepRow ${drag?.isDragging ? "dragging" : ""}`}
    >
      <span
        className="stepGrip"
        {...drag?.attributes}
        {...drag?.listeners}
        role="button"
        tabIndex={0}
        aria-label={`Drag ${step.title}`}
      >
        <DragHandle fontSize="small" />
      </span>
      <Checkbox
        size="small"
        checked={step.done}
        inputProps={{ "aria-label": `Complete ${step.title}` }}
        onChange={() => onPatch(step.id, { done: !step.done })}
      />
      <input
        className={`stepTitle ${step.done ? "done" : ""}`}
        aria-label="Step title"
        value={title}
        maxLength={500}
        onChange={(event) => setTitle(event.target.value)}
        onBlur={save}
        onKeyDown={(event) => {
          if (event.key === "Enter" && !event.nativeEvent.isComposing) {
            event.preventDefault();
            event.currentTarget.blur();
          }
          if (event.key === "Escape") {
            event.stopPropagation();
            cancelling.current = true;
            setTitle(step.title);
            event.currentTarget.blur();
          }
        }}
      />
      <IconButton
        size="small"
        aria-label={`Delete ${step.title}`}
        onClick={() => onDelete(step.id)}
      >
        <Close fontSize="small" />
      </IconButton>
    </div>
  );
}

function DetailPane({
  task,
  lists,
  notificationsReady,
  onEnableNotifications,
  onClose,
  onPatch,
  onDelete,
  onAddStep,
  onPatchStep,
  onDeleteStep,
  onMoveStep,
  onDragChange,
}) {
  const [stepTitle, setStepTitle] = useState("");
  const [title, setTitle] = useState(task?.title || "");
  const [note, setNote] = useState(task?.note || "");
  useEffect(() => setTitle(task?.title || ""), [task?.id, task?.title]);
  useEffect(() => setNote(task?.note || ""), [task?.id, task?.note]);
  if (!task) return null;
  const inMyDay = task.myDay === todayKey();
  async function addStep(event) {
    event.preventDefault();
    if (!stepTitle.trim()) return;
    await onAddStep(task.id, stepTitle);
    setStepTitle("");
  }
  async function setReminder(value) {
    if (value?.isValid() && !(await onEnableNotifications())) return false;
    await onPatch(task.id, {
      reminderAt: value?.isValid() ? value.toISOString() : null,
    });
    return true;
  }
  return (
    <aside className="detailPane" aria-label="Task details">
      <header className="detailHeader">
        <IconButton aria-label="Back to list" onClick={onClose}>
          <ChevronLeft />
        </IconButton>
        <span>Task details</span>
        <IconButton aria-label="Close task details" onClick={onClose}>
          <Close />
        </IconButton>
      </header>
      <section className="detailCard taskHeadline">
        <IconButton onClick={() => onPatch(task.id, { done: !task.done })}>
          {task.done ? <Check /> : <RadioButtonUnchecked />}
        </IconButton>
        <TextField
          variant="standard"
          fullWidth
          multiline
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          onBlur={() => {
            const clean = title.trim();
            if (clean && clean !== task.title)
              onPatch(task.id, { title: clean });
            else setTitle(task.title);
          }}
        />
        <IconButton
          onClick={() => onPatch(task.id, { important: !task.important })}
        >
          {task.important ? <Star /> : <StarBorder />}
        </IconButton>
      </section>
      <section className="detailCard stepsCard">
        <SortableList
          items={sortSteps(task.steps)}
          onDragChange={onDragChange}
          onReorder={(id, overId) => onMoveStep(task.id, id, overId)}
        >
          {(step, drag) => (
            <StepRow
              step={step}
              drag={drag}
              onPatch={onPatchStep}
              onDelete={onDeleteStep}
            />
          )}
        </SortableList>
        <form className="addStep" onSubmit={addStep}>
          <Add />
          <input
            value={stepTitle}
            onChange={(e) => setStepTitle(e.target.value)}
            placeholder="Add step"
          />
        </form>
      </section>
      <section className="detailCard actionCard">
        <button
          className={inMyDay ? "selected" : ""}
          onClick={() =>
            onPatch(task.id, { myDay: inMyDay ? null : todayKey() })
          }
        >
          <Sunny />
          <span>{inMyDay ? "Added to My Day" : "Add to My Day"}</span>
          {inMyDay && <Check />}
        </button>
      </section>
      <section className="detailCard taskListPicker">
        <TextField
          select
          fullWidth
          label="List"
          value={task.listId}
          onChange={(event) => onPatch(task.id, { listId: event.target.value })}
        >
          {lists.map((list) => (
            <MenuItem key={list.id} value={list.id}>
              {list.name}
            </MenuItem>
          ))}
        </TextField>
      </section>
      <section className="detailCard scheduleCard">
        <ReminderControl
          taskId={task.id}
          value={task.reminderAt}
          notificationsReady={notificationsReady}
          onSave={setReminder}
        />

        <DueDateControl
          taskId={task.id}
          value={task.dueDate}
          onSave={(dueDate) => onPatch(task.id, { dueDate })}
        />
        <div className="pickerRow">
          <EventRepeat />
          <Select
            displayEmpty
            value={task.repeatRule || ""}
            onChange={(e) =>
              onPatch(task.id, { repeatRule: e.target.value || null })
            }
          >
            <MenuItem value="">Does not repeat</MenuItem>
            <MenuItem value="daily">Daily</MenuItem>
            <MenuItem value="weekdays">Weekdays</MenuItem>
            <MenuItem value="weekly">Weekly</MenuItem>
            <MenuItem value="monthly">Monthly</MenuItem>
            <MenuItem value="yearly">Yearly</MenuItem>
          </Select>
        </div>
      </section>
      <section className="detailCard noteCard">
        <TextField
          fullWidth
          multiline
          minRows={5}
          placeholder="Add note"
          value={note}
          onChange={(e) => setNote(e.target.value)}
          onBlur={() => note !== task.note && onPatch(task.id, { note })}
        />
      </section>
      <footer className="detailFooter">
        <span>Created {formatJalali(task.createdAt)}</span>
        <IconButton color="error" onClick={() => onDelete(task.id)}>
          <DeleteOutline />
        </IconButton>
      </footer>
    </aside>
  );
}

function App() {
  const cachedAtStartup = useRef(readCachedState());
  const pendingAtStartup = useRef(readOutbox());
  const [authenticated, setAuthenticated] = useState(null);
  const [state, setState] = useState(
    () => pendingAtStartup.current || cachedAtStartup.current || emptyState(),
  );
  const stateRef = useRef(state);
  const stateVersion = useRef(0);
  const [view, setView] = useState("today");
  const [selectedId, setSelectedId] = useState(null);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [addTitle, setAddTitle] = useState("");
  const addTaskInput = useRef(null);
  const [error, setError] = useState("");
  const [newListOpen, setNewListOpen] = useState(false);
  const [newListName, setNewListName] = useState("");
  const [editingList, setEditingList] = useState(null);
  const [currentDay, setCurrentDay] = useState(todayKey());
  const [calendarDate, setCalendarDate] = useState(() => moment());
  const [notificationsReady, setNotificationsReady] = useState(false);
  const [completedOpen, setCompletedOpen] = useState(false);
  const [search, setSearch] = useState("");
  const [searchOpen, setSearchOpen] = useState(false);
  const [mobileAddOpen, setMobileAddOpen] = useState(false);
  const [listMenu, setListMenu] = useState(null);
  const [syncPending, setSyncPending] = useState(false);
  const [online, setOnline] = useState(navigator.onLine);
  const swipeStart = useRef(null);
  const draggingTask = useRef(false);
  const taskArea = useRef(null);
  const ignoreClickUntil = useRef(0);
  useEffect(() => {
    const area = taskArea.current;
    if (!area || !authenticated) return;
    function start(event) {
      if (
        innerWidth > 800 ||
        mobileOpen ||
        selectedId ||
        draggingTask.current ||
        event.touches.length !== 1 ||
        event.target.closest("button, input, textarea, select")
      )
        return;
      const touch = event.touches[0];
      swipeStart.current = { x: touch.clientX, y: touch.clientY };
    }
    function move(event) {
      const origin = swipeStart.current;
      if (!origin || draggingTask.current || event.touches.length !== 1) return;
      const touch = event.touches[0];
      const dx = touch.clientX - origin.x,
        dy = Math.abs(touch.clientY - origin.y);
      if (dy > 24 && dy > Math.abs(dx)) {
        swipeStart.current = null;
        return;
      }
      if (dx > 16 && dx > dy * 1.4 && event.cancelable) event.preventDefault();
      if (dx > 72 && dx > dy * 1.4) {
        swipeStart.current = null;
        ignoreClickUntil.current = performance.now() + 400;
        openMobileNav();
      }
    }
    const end = () => {
      swipeStart.current = null;
    };
    area.addEventListener("touchstart", start, { passive: true });
    area.addEventListener("touchmove", move, { passive: false });
    area.addEventListener("touchend", end);
    area.addEventListener("touchcancel", end);
    return () => {
      area.removeEventListener("touchstart", start);
      area.removeEventListener("touchmove", move);
      area.removeEventListener("touchend", end);
      area.removeEventListener("touchcancel", end);
    };
  }, [authenticated, mobileOpen, selectedId, view]);
  const [deleteConfirm, setDeleteConfirm] = useState(null);
  const [contextMenu, setContextMenu] = useState(null);
  const [backgroundUrl, setBackgroundUrl] = useState("");
  const [backgroundRevision, setBackgroundRevision] = useState(0);
  const uploadInput = useRef(null);
  useEffect(() => {
    let active = true,
      url;
    setBackgroundUrl("");
    background(view)
      .then((file) => {
        if (active && file) {
          url = URL.createObjectURL(file);
          setBackgroundUrl(url);
        }
      })
      .catch(() => {});
    return () => {
      active = false;
      if (url) URL.revokeObjectURL(url);
    };
  }, [view, backgroundRevision]);
  async function uploadBackground(event) {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    if (
      !["image/jpeg", "image/png", "image/webp"].includes(file.type) ||
      file.size > 8 * 1024 * 1024
    ) {
      setError("Choose a JPG, PNG or WebP image under 8 MB.");
      return;
    }
    try {
      await background(view, file);
      setBackgroundRevision((x) => x + 1);
    } catch {
      setError("Could not save this background on your device.");
    }
  }
  async function clearBackground() {
    try {
      await background(view, null);
      setBackgroundRevision((x) => x + 1);
    } catch {
      setError("Could not remove the background.");
    }
  }
  const [sidebarWidth, setSidebarWidth] = useState(() =>
    Math.min(
      380,
      Math.max(
        190,
        Number(localStorage.getItem("ledger-sidebar-width")) || 250,
      ),
    ),
  );

  const fail = (error) => {
    if (error.unauthorized) setAuthenticated(false);
    else setError(error.message);
  };
  function commitState(update, dirty = true) {
    const next = normalizeState(
      typeof update === "function" ? update(stateRef.current) : update,
    );
    stateRef.current = next;
    stateVersion.current += 1;
    setState(next);
    writeCachedState(next);
    if (dirty) {
      setSyncPending(true);
      writeOutbox(next);
    }
    return next;
  }
  async function load() {
    const version = stateVersion.current;
    try {
      const next = await request("/sync", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(stateRef.current),
      });
      const changedWhileSyncing = version !== stateVersion.current;
      if (!changedWhileSyncing) {
        commitState(next, false);
        removeOutbox();
      }
      setSyncPending(changedWhileSyncing);
      setOnline(true);
      setAuthenticated(true);
      if (changedWhileSyncing) queueMicrotask(() => load());
    } catch (error) {
      const disconnected = error instanceof TypeError || !navigator.onLine;
      setOnline(!disconnected);
      if (error.unauthorized) fail(error);
      else if (
        !disconnected ||
        (!stateRef.current.lists.length && !stateRef.current.tasks.length)
      )
        fail(error);
    }
  }
  async function refreshRemote() {
    if (draggingTask.current) return;
    try {
      const remote = await request("/state");
      if (draggingTask.current) return;
      const local = stateRef.current;
      const dirty = readOutbox();
      if (dirty) {
        await load();
        return;
      }
      const next = normalizeState({
        ...remote,
        archivedTasks: remote.archivedTasks || local.archivedTasks || [],
      });
      stateRef.current = next;
      setState(next);
      writeCachedState(next);
      setOnline(true);
      setSyncPending(false);
    } catch (error) {
      const disconnected = error instanceof TypeError || !navigator.onLine;
      setOnline(!disconnected);
      if (error.unauthorized) fail(error);
    }
  }
  useEffect(() => {
    const applyNavigation = (entry) => {
      const next = readNavigation(entry);
      setView(next.view);
      setSelectedId(next.selectedId);
      setMobileOpen(next.mobileOpen);
      setNewListOpen(next.newListOpen);
      setDeleteConfirm(next.deleteConfirm);
      setContextMenu(null);
      setListMenu(null);
      setMobileAddOpen(entry?.layer === "add-task");
    };
    if (!history.state?.ledger) {
      const taskId = new URLSearchParams(location.search).get("task");
      const taskUrl = `${location.pathname}${location.search}`;
      history.replaceState(
        { ledger: true, view: "today" },
        "",
        location.pathname,
      );
      if (taskId)
        history.pushState(
          { ledger: true, view: "today", layer: "task", taskId },
          "",
          taskUrl,
        );
    }
    applyNavigation(history.state);
    const onPopState = (event) => applyNavigation(event.state);
    addEventListener("popstate", onPopState);
    return () => removeEventListener("popstate", onPopState);
  }, []);
  useEffect(() => {
    function onEscape(event) {
      if (
        event.key !== "Escape" ||
        event.defaultPrevented ||
        document.querySelector('[role="dialog"], [role="menu"]')
      )
        return;
      if (mobileAddOpen) {
        event.preventDefault();
        closeMobileAdd();
      } else if (searchOpen) {
        event.preventDefault();
        setSearch("");
        setSearchOpen(false);
      } else if (selectedId) {
        event.preventDefault();
        document.activeElement?.blur();
        closeSelectedTask();
      } else if (
        mobileOpen ||
        view !== "today" ||
        event.target.closest?.(".sidebar")
      ) {
        event.preventDefault();
        history.replaceState(
          { ledger: true, view: "today" },
          "",
          location.pathname,
        );
        setView("today");
        setMobileOpen(false);
        document.querySelector(".topbar h1")?.focus();
      }
    }
    addEventListener("keydown", onEscape);
    return () => removeEventListener("keydown", onEscape);
  }, [selectedId, mobileOpen, view, searchOpen, mobileAddOpen]);
  useEffect(() => {
    fetch(`${API}/auth/status`)
      .then((r) => {
        if (!r.ok) throw new Error(`Request failed (${r.status})`);
        return r.json();
      })
      .then((x) => {
        if (x.authenticated) {
          localStorage.setItem(AUTH_CACHE_KEY, "1");
          load();
        } else setAuthenticated(false);
      })
      .catch(() => {
        if (
          localStorage.getItem(AUTH_CACHE_KEY) === "1" &&
          (pendingAtStartup.current || cachedAtStartup.current)
        ) {
          setAuthenticated(true);
          setOnline(false);
        } else setAuthenticated(false);
      });
  }, []);
  useEffect(() => {
    const refresh = () => {
      if (!document.hidden && authenticated) refreshRemote();
    };
    const poll = setInterval(() => {
      if (navigator.onLine && !document.hidden && authenticated)
        refreshRemote();
    }, 5000);
    const reconnect = () => {
      setOnline(true);
      if (authenticated) load();
    };
    const disconnect = () => setOnline(false);
    document.addEventListener("visibilitychange", refresh);
    addEventListener("online", reconnect);
    addEventListener("offline", disconnect);
    return () => {
      clearInterval(poll);
      document.removeEventListener("visibilitychange", refresh);
      removeEventListener("online", reconnect);
      removeEventListener("offline", disconnect);
    };
  }, [authenticated]);
  useEffect(() => {
    const timer = setInterval(() => setCurrentDay(todayKey()), 60_000);
    return () => clearInterval(timer);
  }, []);
  useEffect(() => {
    if (
      authenticated &&
      "Notification" in window &&
      Notification.permission === "granted"
    )
      enableNotifications()
        .then(() => setNotificationsReady(true))
        .catch(() => setNotificationsReady(false));
  }, [authenticated]);
  useEffect(() => {
    setCompletedOpen(false);
    setSearch("");
    setSearchOpen(false);
    setMobileAddOpen(false);
  }, [view]);

  const selectedTask = state.tasks.find((task) => task.id === selectedId);
  const contextTask = state.tasks.find(
    (task) => task.id === contextMenu?.taskId,
  );
  const selectedDateKey = toStorageDate(calendarDate);
  const visibleTasks = useMemo(
    () =>
      view === "calendar"
        ? state.tasks.filter(
            (task) =>
              task.dueDate === selectedDateKey ||
              task.myDay === selectedDateKey ||
              (task.reminderAt &&
                toStorageDate(moment(task.reminderAt)) === selectedDateKey),
          )
        : state.tasks.filter((task) => isTaskInView(task, view, currentDay)),
    [state.tasks, view, currentDay, selectedDateKey],
  );
  const matchingTasks = useMemo(
    () =>
      visibleTasks.filter((task) =>
        task.title
          .toLocaleLowerCase()
          .includes(search.trim().toLocaleLowerCase()),
      ),
    [visibleTasks, search],
  );
  const activeTasks = useMemo(
    () => sortTasks(matchingTasks.filter((task) => !task.done)),
    [matchingTasks],
  );
  const completedTasks = useMemo(
    () => sortTasks(matchingTasks.filter((task) => task.done)),
    [matchingTasks],
  );
  const counts = useMemo(
    () =>
      Object.fromEntries(
        [...views.map((x) => x.id), ...state.lists.map((x) => x.id)].map(
          (id) => [
            id,
            state.tasks.filter(
              (task) =>
                !task.done &&
                (id === "calendar"
                  ? task.dueDate === selectedDateKey ||
                    task.myDay === selectedDateKey
                  : isTaskInView(task, id, currentDay)),
            ).length,
          ],
        ),
      ),
    [state, currentDay, selectedDateKey],
  );
  const title =
    views.find((x) => x.id === view)?.label ||
    state.lists.find((x) => x.id === view)?.name ||
    "Tasks";

  async function enableNotifications() {
    if (
      !("serviceWorker" in navigator) ||
      !("PushManager" in window) ||
      !("Notification" in window)
    )
      throw new Error("Push notifications are not supported on this device.");
    const permission =
      Notification.permission === "granted"
        ? "granted"
        : await Notification.requestPermission();
    if (permission !== "granted")
      throw new Error("Allow notifications to receive task reminders.");
    const registration = await navigator.serviceWorker.ready;
    const { publicKey } = await request("/push/public-key");
    let subscription = await registration.pushManager.getSubscription();
    if (!subscription)
      subscription = await registration.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: urlBase64ToUint8Array(publicKey),
      });
    await request("/push/subscribe", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(subscription),
    });
    setNotificationsReady(true);
    return true;
  }
  async function requestNotifications() {
    try {
      await enableNotifications();
    } catch (error) {
      if ("Notification" in window && Notification.permission === "denied")
        fail(
          new Error(
            "Notifications are blocked by your browser. Allow them in site settings, then try again.",
          ),
        );
      else fail(error);
    }
  }
  async function disableNotifications() {
    if (!("serviceWorker" in navigator) || !("PushManager" in window)) return;
    const registration = await navigator.serviceWorker.ready;
    const subscription = await registration.pushManager.getSubscription();
    if (!subscription) return;
    await request("/push/unsubscribe", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ endpoint: subscription.endpoint }),
    });
    await subscription.unsubscribe();
    setNotificationsReady(false);
  }
  async function patchTask(id, patch, localOnly = false) {
    commitState((old) => ({
      ...old,
      tasks: old.tasks.map((task) =>
        task.id === id ? { ...task, ...patch, updatedAt: nowISO() } : task,
      ),
    }));
    if (!localOnly && navigator.onLine) await load();
  }
  async function addTask(event) {
    event.preventDefault();
    const title = addTitle.trim();
    if (!title) return;
    const listId = [
      "today",
      "important",
      "planned",
      "calendar",
      "all",
    ].includes(view)
      ? "all"
      : view;
    const timestamp = nowISO();
    const task = {
      id: makeId(),
      listId,
      title,
      done: false,
      myDay:
        view === "today"
          ? currentDay
          : view === "calendar"
            ? selectedDateKey
            : null,
      important: view === "important",
      reminderAt: null,
      dueDate:
        view === "planned"
          ? currentDay
          : view === "calendar"
            ? selectedDateKey
            : null,
      repeatRule: null,
      note: "",
      steps: [],
      createdAt: timestamp,
      updatedAt: timestamp,
    };
    commitState((old) => ({ ...old, tasks: [task, ...old.tasks] }));
    setAddTitle("");
    addTaskInput.current?.focus();
    if (navigator.onLine) await load();
  }
  async function deleteTask(id) {
    const deletedAt = nowISO();
    const task = stateRef.current.tasks.find((x) => x.id === id);
    if (!task) return;
    commitState((old) => ({
      ...old,
      tasks: old.tasks.filter((x) => x.id !== id),
      deletedTasks: [
        ...old.deletedTasks.filter((x) => x.id !== id),
        { id, deletedAt, task },
      ],
    }));
    closeSelectedTask();
    if (navigator.onLine) await load();
  }
  async function addStep(taskId, title) {
    const timestamp = nowISO();
    const steps =
      stateRef.current.tasks.find((task) => task.id === taskId)?.steps || [];
    const position =
      Math.max(0, ...steps.map((step) => step.position || 0)) + 1;
    const step = {
      id: makeId(),
      taskId,
      title: title.trim(),
      done: false,
      position,
      createdAt: timestamp,
      updatedAt: timestamp,
    };
    commitState((old) => ({
      ...old,
      tasks: old.tasks.map((task) =>
        task.id === taskId
          ? {
              ...task,
              updatedAt: timestamp,
              steps: [...(task.steps || []), step],
            }
          : task,
      ),
    }));
    if (navigator.onLine) await load();
  }
  async function patchStep(id, patch) {
    const timestamp = nowISO();
    commitState((old) => ({
      ...old,
      tasks: old.tasks.map((task) =>
        task.steps?.some((step) => step.id === id)
          ? {
              ...task,
              updatedAt: timestamp,
              steps: task.steps.map((step) =>
                step.id === id
                  ? { ...step, ...patch, updatedAt: timestamp }
                  : step,
              ),
            }
          : task,
      ),
    }));
    if (navigator.onLine) await load();
  }
  async function reorderStep(taskId, stepId, targetId) {
    const updatedAt = nowISO();
    commitState((old) => ({
      ...old,
      tasks: old.tasks.map((task) =>
        task.id === taskId
          ? {
              ...task,
              updatedAt,
              steps: moveStep(task.steps, stepId, targetId, updatedAt),
            }
          : task,
      ),
    }));
    if (navigator.onLine) await load();
  }
  async function reorderTask(id, targetId) {
    const moved = moveTask(activeTasks, id, targetId, nowISO());
    if (moved === activeTasks) return;
    const byId = new Map(moved.map((task) => [task.id, task]));
    commitState((old) => ({
      ...old,
      tasks: old.tasks.map((task) => byId.get(task.id) || task),
    }));
    if (navigator.onLine) await load();
  }
  async function deleteStep(id) {
    const deletedAt = nowISO();
    commitState((old) => ({
      ...old,
      deletedSteps: [
        ...old.deletedSteps.filter((x) => x.id !== id),
        { id, deletedAt },
      ],
      tasks: old.tasks.map((task) => ({
        ...task,
        steps: task.steps?.filter((step) => step.id !== id),
      })),
    }));
    if (navigator.onLine) await load();
  }
  async function createList() {
    const name = newListName.trim();
    if (!name) return;
    const timestamp = nowISO();
    if (editingList) {
      commitState((old) => ({
        ...old,
        lists: old.lists.map((list) =>
          list.id === editingList.id
            ? { ...list, name, updatedAt: timestamp }
            : list,
        ),
      }));
      closeNewList();
      if (navigator.onLine) await load();
      return;
    }
    const list = {
      id: makeId(),
      name,
      createdAt: timestamp,
      updatedAt: timestamp,
    };
    commitState((old) => ({ ...old, lists: [...old.lists, list] }));
    history.replaceState(
      { ledger: true, view: list.id },
      "",
      location.pathname,
    );
    setView(list.id);
    setNewListName("");
    setNewListOpen(false);
    if (navigator.onLine) await load();
  }
  async function deleteList(list) {
    if (!confirm(`Delete “${list.name}” and its tasks?`)) return;
    const deletedAt = nowISO();
    commitState((old) => ({
      ...old,
      lists: old.lists.filter((x) => x.id !== list.id),
      tasks: old.tasks.filter((x) => x.listId !== list.id),
      deletedLists: [
        ...old.deletedLists.filter((x) => x.id !== list.id),
        { id: list.id, deletedAt },
      ],
      deletedTasks: [
        ...old.deletedTasks,
        ...old.tasks
          .filter((x) => x.listId === list.id)
          .map((task) => ({ id: task.id, deletedAt })),
      ],
    }));
    if (view === list.id) {
      history.replaceState(
        { ledger: true, view: "today" },
        "",
        location.pathname,
      );
      setView("today");
    }
    if (navigator.onLine) await load();
  }
  async function logout() {
    try {
      await disableNotifications();
    } catch (_error) {}
    await fetch(`${API}/auth/logout`, { method: "POST" }).catch(() => {});
    commitState(emptyState(), false);
    removeCachedState();
    removeOutbox();
    localStorage.removeItem(AUTH_CACHE_KEY);
    history.replaceState(
      { ledger: true, view: "today" },
      "",
      location.pathname,
    );
    setView("today");
    setSelectedId(null);
    setMobileOpen(false);
    setNewListOpen(false);
    setAuthenticated(false);
  }
  function navigateView(nextView) {
    const entry = { ledger: true, view: nextView };
    if (history.state?.layer === "sidebar")
      history.replaceState(entry, "", location.pathname);
    else if (nextView !== view) history.pushState(entry, "", location.pathname);
    setView(nextView);
    setMobileOpen(false);
    setSelectedId(null);
    requestAnimationFrame(() => document.querySelector(".topbar h1")?.focus());
  }
  function openTask(id) {
    const entry = { ledger: true, view, layer: "task", taskId: id };
    if (history.state?.layer === "task")
      history.replaceState(entry, "", `?task=${encodeURIComponent(id)}`);
    else history.pushState(entry, "", `?task=${encodeURIComponent(id)}`);
    setSelectedId(id);
  }
  function openTaskMenu(event, task) {
    const rect = event.currentTarget.getBoundingClientRect();
    history.pushState({ ledger: true, view, layer: "task-menu" }, "");
    setContextMenu({
      taskId: task.id,
      left: event.clientX || rect.left + 20,
      top: event.clientY || rect.bottom,
    });
  }
  function openListMenu(event, list) {
    const rect = event.currentTarget.getBoundingClientRect();
    if (history.state?.layer !== "list-menu")
      history.pushState(
        { ledger: true, view, layer: "list-menu", fromSidebar: mobileOpen },
        "",
      );
    setListMenu({
      list,
      left: event.clientX || rect.left + 20,
      top: event.clientY || rect.bottom,
    });
  }
  function closeListMenu() {
    setListMenu(null);
    if (history.state?.layer === "list-menu") history.back();
  }
  function openMobileAdd() {
    history.pushState({ ledger: true, view, layer: "add-task" }, "");
    setMobileAddOpen(true);
    requestAnimationFrame(() => {
      addTaskInput.current?.scrollIntoView({ block: "nearest" });
      addTaskInput.current?.focus();
    });
  }
  function closeMobileAdd() {
    setMobileAddOpen(false);
    if (history.state?.layer === "add-task") history.back();
  }
  function closeTaskMenu() {
    setContextMenu(null);
    if (history.state?.layer === "task-menu") history.back();
  }
  function applyTaskAction(patch) {
    const taskId = contextMenu.taskId;
    closeTaskMenu();
    patchTask(taskId, patch);
  }
  function confirmTaskDelete(id, fromMenu = false) {
    if (fromMenu) {
      history.replaceState(
        { ledger: true, view, layer: "task", taskId: id },
        "",
        `?task=${encodeURIComponent(id)}`,
      );
      setSelectedId(id);
      setContextMenu(null);
    }
    history.pushState(
      { ledger: true, view, layer: "delete-confirm", taskId: id },
      "",
    );
    setDeleteConfirm(id);
  }
  function closeSelectedTask() {
    setSelectedId(null);
    setDeleteConfirm(null);
    if (history.state?.layer === "delete-confirm") history.go(-2);
    else if (history.state?.layer === "task") history.back();
    else history.replaceState({ ledger: true, view }, "", location.pathname);
    requestAnimationFrame(() => document.querySelector(".topbar h1")?.focus());
  }
  function openMobileNav() {
    if (!mobileOpen)
      history.pushState(
        { ledger: true, view, layer: "sidebar" },
        "",
        location.pathname,
      );
    setMobileOpen(true);
  }
  function closeMobileNav() {
    if (history.state?.layer === "sidebar") history.back();
    else setMobileOpen(false);
  }
  function openNewList(list = null) {
    setEditingList(list?.id ? list : null);
    setNewListName(list?.id ? list.name : "");
    const method =
      history.state?.layer === "list-menu" ? "replaceState" : "pushState";
    setListMenu(null);
    history[method](
      { ledger: true, view, layer: "new-list" },
      "",
      location.pathname,
    );
    setNewListOpen(true);
  }
  function closeNewList() {
    if (history.state?.layer === "new-list") history.back();
    else setNewListOpen(false);
  }
  function closeLayer(layer, setter) {
    if (history.state?.layer === layer) history.back();
    else setter(false);
  }
  function startSidebarResize(event) {
    if (innerWidth <= 800) return;
    event.preventDefault();
    const startX = event.clientX;
    const startWidth = sidebarWidth;
    let finalWidth = startWidth;
    document.body.classList.add("resizingSidebar");
    const move = (moveEvent) => {
      finalWidth = Math.min(
        380,
        Math.max(190, startWidth + moveEvent.clientX - startX),
      );
      setSidebarWidth(finalWidth);
    };
    const stop = () => {
      localStorage.setItem(
        "ledger-sidebar-width",
        String(Math.round(finalWidth)),
      );
      document.body.classList.remove("resizingSidebar");
      removeEventListener("pointermove", move);
      removeEventListener("pointerup", stop);
      removeEventListener("pointercancel", stop);
    };
    addEventListener("pointermove", move);
    addEventListener("pointerup", stop);
    addEventListener("pointercancel", stop);
  }

  function renderTask(task, drag) {
    return (
      <TaskRow
        key={task.id}
        task={task}
        drag={drag}
        currentDay={currentDay}
        listName={
          view !== task.listId
            ? state.lists.find((list) => list.id === task.listId)?.name
            : null
        }
        onOpen={openTask}
        onContextMenu={openTaskMenu}
        onToggleDone={(task) => patchTask(task.id, { done: !task.done })}
        onToggleImportant={(task) =>
          patchTask(task.id, { important: !task.important })
        }
      />
    );
  }

  if (authenticated === null)
    return (
      <div className="centerLoader">
        <CircularProgress />
      </div>
    );
  if (!authenticated) return <Login onLogin={load} />;
  return (
    <div
      className={`appShell ${selectedTask ? "detailsOpen" : ""}`}
      onClickCapture={(event) => {
        const fromTouch =
          event.nativeEvent.pointerType === "touch" ||
          event.nativeEvent.sourceCapabilities?.firesTouchEvents;
        if (fromTouch && performance.now() < ignoreClickUntil.current) {
          event.preventDefault();
          event.stopPropagation();
          ignoreClickUntil.current = 0;
        }
      }}
      style={{
        "--sidebar-width": `${sidebarWidth}px`,
        "--accent": "#5fb494",
        "--page-bg": "#14171a",
        "--wallpaper": backgroundUrl ? `url("${backgroundUrl}")` : "none",
      }}
    >
      <Sidebar
        view={view}
        onSelectView={navigateView}
        lists={state.lists}
        counts={counts}
        onNewList={() => openNewList()}
        onListMenu={openListMenu}
        mobileOpen={mobileOpen}
        closeMobile={closeMobileNav}
        onLogout={logout}
        onResizeStart={startSidebarResize}
        notificationsReady={notificationsReady}
        onEnableNotifications={requestNotifications}
      />
      <main
        className="taskArea"
        inert={mobileOpen}
        data-view={view}
        ref={taskArea}
      >
        <header className="topbar">
          <IconButton
            className="menuButton"
            aria-label="Open navigation"
            aria-expanded={mobileOpen}
            onClick={openMobileNav}
          >
            <Menu />
          </IconButton>
          <div>
            <h1
              tabIndex={-1}
              onContextMenu={(event) => {
                const list = state.lists.find(
                  (list) => list.id === view && !SYSTEM_IDS.has(list.id),
                );
                if (list) {
                  event.preventDefault();
                  openListMenu(event, list);
                }
              }}
            >
              {title}
            </h1>
            <span className="dateLine">
              <span>
                {formatJalali(view === "calendar" ? calendarDate : moment())}
              </span>
              <span
                className={`syncBadge ${!online ? "offline" : syncPending ? "syncing" : "idle"}`}
                role="status"
                aria-label={
                  !online
                    ? "Offline; changes will sync when connected"
                    : syncPending
                      ? "Syncing changes"
                      : "All changes synced"
                }
                title={
                  !online
                    ? "Offline — saved on this device"
                    : syncPending
                      ? "Syncing"
                      : "Synced"
                }
              >
                <i />
              </span>
            </span>
          </div>
          <div className="backgroundActions">
            <Tooltip title="Search tasks">
              <IconButton
                aria-label="Search tasks"
                aria-expanded={searchOpen}
                onClick={() => {
                  setSearchOpen((open) => !open);
                  setSearch("");
                }}
              >
                <Search />
              </IconButton>
            </Tooltip>
            <input
              ref={uploadInput}
              type="file"
              accept="image/jpeg,image/png,image/webp"
              hidden
              onChange={uploadBackground}
            />
            <Tooltip title="Upload background for this list">
              <IconButton
                aria-label="Upload background for this list"
                onClick={() => uploadInput.current?.click()}
              >
                <ImageOutlined />
              </IconButton>
            </Tooltip>
            {backgroundUrl && (
              <IconButton
                aria-label="Remove list background"
                onClick={clearBackground}
              >
                <Close />
              </IconButton>
            )}
          </div>
        </header>
        <div
          key={view}
          className={`taskScroller ${view === "calendar" ? "calendarView" : ""}`}
        >
          {view === "calendar" && (
            <CalendarPanel
              value={calendarDate}
              onChange={setCalendarDate}
              tasks={state.tasks}
            />
          )}
          <form
            className={`quickAdd ${mobileAddOpen ? "mobileOpen" : ""}`}
            onSubmit={addTask}
          >
            <Add />
            <input
              ref={addTaskInput}
              aria-label={`Add a task to ${title}`}
              placeholder="Add a task"
              value={addTitle}
              onChange={(e) => setAddTitle(e.target.value)}
            />
            <button type="submit" disabled={!addTitle.trim()}>
              Add
            </button>
            {mobileAddOpen && (
              <IconButton
                className="closeCapture"
                aria-label="Close task entry"
                onClick={closeMobileAdd}
              >
                <Close />
              </IconButton>
            )}
          </form>
          <section className="taskList">
            {searchOpen && (
              <div className="taskFilter">
                <Search fontSize="small" />
                <input
                  autoFocus
                  type="search"
                  aria-label="Find a task in this list"
                  placeholder="Find a task"
                  value={search}
                  onChange={(event) => setSearch(event.target.value)}
                />
                <IconButton
                  size="small"
                  aria-label="Close search"
                  onClick={() => {
                    setSearch("");
                    setSearchOpen(false);
                  }}
                >
                  <Close fontSize="small" />
                </IconButton>
              </div>
            )}
            <SortableList
              items={activeTasks}
              onReorder={reorderTask}
              onDragChange={(active) => {
                draggingTask.current = active;
                if (active) swipeStart.current = null;
              }}
            >
              {renderTask}
            </SortableList>
            {!matchingTasks.length && (
              <div className="empty">
                <TaskAlt />
                <h2>{search ? "No matching tasks" : "Nothing here"}</h2>
              </div>
            )}
            {!!completedTasks.length && (
              <section
                className={`completedSection ${completedOpen ? "open" : ""}`}
              >
                <button
                  className="completedToggle"
                  type="button"
                  aria-expanded={completedOpen}
                  aria-controls="completed-tasks"
                  onClick={() => setCompletedOpen((open) => !open)}
                >
                  <ChevronRight />
                  <strong>Completed</strong>
                  <span>{completedTasks.length}</span>
                </button>
                {completedOpen && (
                  <div className="completedTasks" id="completed-tasks">
                    {completedTasks.map((task) => renderTask(task, null))}
                  </div>
                )}
              </section>
            )}
          </section>
        </div>
        {!mobileOpen && !selectedTask && !mobileAddOpen && (
          <button
            className="mobileAddButton"
            aria-label="Add task"
            onClick={openMobileAdd}
          >
            <Add />
          </button>
        )}
      </main>
      <DetailPane
        task={selectedTask}
        lists={state.lists}
        notificationsReady={notificationsReady}
        onEnableNotifications={async () => {
          try {
            return await enableNotifications();
          } catch (error) {
            fail(error);
            return false;
          }
        }}
        onClose={closeSelectedTask}
        onPatch={patchTask}
        onDelete={confirmTaskDelete}
        onAddStep={addStep}
        onPatchStep={patchStep}
        onDeleteStep={deleteStep}
        onMoveStep={reorderStep}
        onDragChange={(active) => {
          draggingTask.current = active;
        }}
      />
      <Dialog
        open={!!deleteConfirm}
        onClose={() =>
          closeLayer("delete-confirm", () => setDeleteConfirm(null))
        }
        fullWidth
        maxWidth="xs"
        className="confirmDialog"
      >
        <DialogTitle>Delete this task?</DialogTitle>
        <DialogContent>
          <p>Delete this task from your lists?</p>
        </DialogContent>
        <DialogActions>
          <Button
            onClick={() =>
              closeLayer("delete-confirm", () => setDeleteConfirm(null))
            }
          >
            Cancel
          </Button>
          <Button
            color="error"
            variant="contained"
            onClick={() => {
              deleteTask(deleteConfirm);
            }}
          >
            Delete task
          </Button>
        </DialogActions>
      </Dialog>
      <Dialog open={newListOpen} onClose={closeNewList} fullWidth maxWidth="xs">
        <DialogTitle>{editingList ? "Rename list" : "New list"}</DialogTitle>
        <DialogContent>
          <TextField
            autoFocus
            fullWidth
            margin="dense"
            label="List name"
            value={newListName}
            onChange={(e) => setNewListName(e.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Enter" && !event.nativeEvent.isComposing) {
                event.preventDefault();
                createList();
              }
            }}
          />
        </DialogContent>
        <DialogActions>
          <Button onClick={closeNewList}>Cancel</Button>
          <Button
            variant="contained"
            disabled={!newListName.trim()}
            onClick={createList}
          >
            {editingList ? "Save" : "Create"}
          </Button>
        </DialogActions>
      </Dialog>
      <ActionMenu
        open={!!contextTask}
        onClose={closeTaskMenu}
        anchorReference="anchorPosition"
        anchorPosition={
          contextMenu
            ? { top: contextMenu.top, left: contextMenu.left }
            : undefined
        }
        slotProps={{
          paper: { sx: { minWidth: 230, maxHeight: "min(70vh, 480px)" } },
        }}
      >
        {contextTask && [
          <MenuItem
            key="done"
            onClick={() => applyTaskAction({ done: !contextTask.done })}
          >
            {contextTask.done ? "Mark incomplete" : "Mark complete"}
          </MenuItem>,
          <MenuItem
            key="important"
            onClick={() =>
              applyTaskAction({ important: !contextTask.important })
            }
          >
            {contextTask.important ? "Remove from Important" : "Mark important"}
          </MenuItem>,
          <MenuItem
            key="today"
            onClick={() =>
              applyTaskAction({
                myDay: contextTask.myDay === currentDay ? null : currentDay,
              })
            }
          >
            {contextTask.myDay === currentDay
              ? "Remove from My Day"
              : "Add to My Day"}
          </MenuItem>,
          <Divider key="divider" />,
          <li key="move-label" className="menuLabel" role="presentation">
            Move to
          </li>,
          ...state.lists.map((list) => (
            <MenuItem
              key={list.id}
              disabled={contextTask.listId === list.id}
              onClick={() => applyTaskAction({ listId: list.id })}
            >
              {list.name}
            </MenuItem>
          )),
          <Divider key="delete-divider" />,
          <MenuItem
            key="delete"
            sx={{ color: "error.main" }}
            onClick={() => confirmTaskDelete(contextTask.id, true)}
          >
            Delete task
          </MenuItem>,
        ]}
      </ActionMenu>
      <ActionMenu
        open={!!listMenu}
        onClose={closeListMenu}
        anchorReference="anchorPosition"
        anchorPosition={
          listMenu ? { top: listMenu.top, left: listMenu.left } : undefined
        }
      >
        <MenuItem onClick={() => openNewList(listMenu.list)}>
          Rename list
        </MenuItem>
        <MenuItem
          sx={{ color: "error.main" }}
          onClick={() => {
            const list = listMenu.list;
            closeListMenu();
            // Wait for the menu's history entry to close before changing views.
            addEventListener("popstate", () => deleteList(list), {
              once: true,
            });
          }}
        >
          Delete list
        </MenuItem>
      </ActionMenu>
      <Snackbar
        open={!!error}
        autoHideDuration={5000}
        onClose={() => setError("")}
      >
        <Alert severity="error" onClose={() => setError("")}>
          {error}
        </Alert>
      </Snackbar>
    </div>
  );
}

export default App;

function urlBase64ToUint8Array(value) {
  const padding = "=".repeat((4 - (value.length % 4)) % 4);
  const base64 = (value + padding).replace(/-/g, "+").replace(/_/g, "/");
  return Uint8Array.from(atob(base64), (character) => character.charCodeAt(0));
}
