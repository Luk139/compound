import WidgetKit
import SwiftUI
import AppIntents

// MARK: - Shared data (written by the app through WidgetBridgePlugin)

let appGroup: String = (Bundle.main.object(forInfoDictionaryKey: "ALTAppGroups") as? [String])?.first ?? "group.com.lukasfey.compound"

struct HabitItem: Codable, Identifiable {
    let id: String
    let name: String
    var done: Bool
    let due: Bool
    let meta: String
}

struct NextItem: Codable {
    let label: String
    let program: String
    let title: String
    let sub: String
    let progressText: String
    let progressPct: Int
    let type: String?
    let id: String?
}

struct Snapshot: Codable {
    var date: String
    var pct: Int
    var done: Int
    var total: Int
    var habitsDone: Int
    let habitsDue: Int
    let weekColor: String
    var habits: [HabitItem]
    let week: [Double]
    let monthPct: Int
    let next: NextItem?
    let lastRun: String
    let weight: String
    var stale: Bool? = nil
}

enum Store {
    static var defaults: UserDefaults? { UserDefaults(suiteName: appGroup) }

    static func today() -> String {
        let f = DateFormatter()
        f.locale = Locale(identifier: "en_US_POSIX")
        f.dateFormat = "yyyy-MM-dd"
        return f.string(from: Date())
    }

    /// The stored snapshot; from an earlier day it's reset to "nothing done yet today".
    static func load() -> Snapshot? {
        guard let raw = defaults?.string(forKey: "snapshot"),
              let data = raw.data(using: .utf8),
              var s = try? JSONDecoder().decode(Snapshot.self, from: data) else { return nil }
        if s.date != today() {
            s.stale = true
            s.pct = 0; s.done = 0; s.habitsDone = 0
            for i in s.habits.indices { s.habits[i].done = false }
        }
        return s
    }

    static func save(_ s: Snapshot) {
        if let data = try? JSONEncoder().encode(s), let raw = String(data: data, encoding: .utf8) {
            defaults?.set(raw, forKey: "snapshot")
        }
    }

    /// Ticks/unticks a habit in the widget's copy and queues it for the app.
    static func toggle(habitId: String) {
        guard var s = load(), let i = s.habits.firstIndex(where: { $0.id == habitId }) else { return }
        s.habits[i].done.toggle()
        let now = s.habits[i].done
        let habitsDone = s.habits.filter { $0.done && $0.due }.count
        s.done = max(0, s.done + habitsDone - s.habitsDone)
        s.habitsDone = habitsDone
        s.pct = Int((Double(s.done) / Double(max(1, s.total)) * 100).rounded())
        s.date = today()
        s.stale = nil
        save(s)

        var actions = (try? JSONSerialization.jsonObject(with: Data((defaults?.string(forKey: "actions") ?? "[]").utf8))) as? [[String: Any]] ?? []
        actions.append(["type": "habit", "habitId": habitId, "date": today(), "done": now])
        if let data = try? JSONSerialization.data(withJSONObject: actions), let raw = String(data: data, encoding: .utf8) {
            defaults?.set(raw, forKey: "actions")
        }
    }
}

// MARK: - Interactive habit tick (iOS 17+)

struct ToggleHabitIntent: AppIntent {
    static var title: LocalizedStringResource = "Tick habit"
    @Parameter(title: "Habit") var habitId: String

    init() {}
    init(habitId: String) { self.habitId = habitId }

    func perform() async throws -> some IntentResult {
        Store.toggle(habitId: habitId)
        return .result()
    }
}

// MARK: - Timeline

struct Entry: TimelineEntry {
    let date: Date
    let snapshot: Snapshot?
}

struct Provider: TimelineProvider {
    func placeholder(in context: Context) -> Entry { Entry(date: .now, snapshot: nil) }
    func getSnapshot(in context: Context, completion: @escaping (Entry) -> Void) {
        completion(Entry(date: .now, snapshot: Store.load()))
    }
    func getTimeline(in context: Context, completion: @escaping (Timeline<Entry>) -> Void) {
        // refresh right after midnight so a new day starts at 0%
        let midnight = Calendar.current.startOfDay(for: Date().addingTimeInterval(86_400)).addingTimeInterval(60)
        completion(Timeline(entries: [Entry(date: .now, snapshot: Store.load())], policy: .after(midnight)))
    }
}

// MARK: - Look

let violet = Color(red: 0.635, green: 0.349, blue: 1.0)   // #A259FF

extension Color {
    init(hex: String) {
        var v: UInt64 = 0
        Scanner(string: hex.replacingOccurrences(of: "#", with: "")).scanHexInt64(&v)
        self.init(red: Double((v >> 16) & 0xFF) / 255, green: Double((v >> 8) & 0xFF) / 255, blue: Double(v & 0xFF) / 255)
    }
}

struct Label11: View {
    let text: String
    var body: some View {
        Text(text.uppercased()).font(.system(size: 11, weight: .semibold)).foregroundStyle(violet)
    }
}

struct Ring: View {
    let pct: Int
    var line: CGFloat = 9
    var body: some View {
        ZStack {
            Circle().stroke(violet.opacity(0.22), lineWidth: line)
            Circle().trim(from: 0, to: CGFloat(min(pct, 100)) / 100)
                .stroke(violet, style: StrokeStyle(lineWidth: line, lineCap: .round))
                .rotationEffect(.degrees(-90))
        }
    }
}

struct HabitRow: View {
    let habit: HabitItem
    let color: Color
    var body: some View {
        Button(intent: ToggleHabitIntent(habitId: habit.id)) {
            HStack(spacing: 8) {
                ZStack {
                    Circle().strokeBorder(habit.due || habit.done ? color : Color.secondary.opacity(0.5), lineWidth: 1.5)
                    if habit.done {
                        Circle().fill(color)
                        Image(systemName: "checkmark").font(.system(size: 9, weight: .bold)).foregroundStyle(.black)
                    }
                }
                .frame(width: 18, height: 18)
                Text(habit.name).font(.system(size: 13, weight: .medium)).lineLimit(1)
                    .foregroundStyle(habit.due || habit.done ? .primary : .secondary)
                Spacer(minLength: 4)
                if !habit.meta.isEmpty { Text(habit.meta).font(.system(size: 12)).foregroundStyle(.secondary) }
            }
            .frame(height: 22)
        }
        .buttonStyle(.plain)
    }
}

func summary(_ s: Snapshot?) -> String {
    guard let s else { return "Open Compound once" }
    if s.stale == true { return "New day · open the app" }
    return "\(s.done) of \(s.total) done"
}

// MARK: - Widgets

struct TodayView: View {
    let entry: Entry
    var body: some View {
        let pct = entry.snapshot?.pct ?? 0
        VStack(alignment: .leading) {
            HStack(alignment: .top) {
                Ring(pct: pct).frame(width: 58, height: 58)
                Spacer()
                Label11(text: "Today")
            }
            Spacer()
            Text("\(pct)%").font(.system(size: 26, weight: .semibold))
            Text(summary(entry.snapshot)).font(.system(size: 12, weight: .medium)).foregroundStyle(.secondary)
        }
        .widgetURL(URL(string: "compound://open/today"))
    }
}

struct NextView: View {
    let entry: Entry
    var body: some View {
        let n = entry.snapshot?.next
        VStack(alignment: .leading, spacing: 3) {
            Label11(text: n.map { "Up next · \($0.label)" } ?? "Up next")
            Text(n?.title ?? "No program pinned").font(.system(size: 15, weight: .semibold)).lineLimit(2).padding(.top, 3)
            Text(n?.sub ?? "Pin one in the app").font(.system(size: 12, weight: .medium)).foregroundStyle(.secondary).lineLimit(1)
            Spacer()
            if let n, !n.progressText.isEmpty {
                ProgressView(value: Double(n.progressPct), total: 100).tint(violet)
                Text(n.progressText).font(.system(size: 12, weight: .medium)).foregroundStyle(.secondary)
            }
        }
        .widgetURL(URL(string: "compound://open/today"))
    }
}

struct HabitsView: View {
    let entry: Entry
    var body: some View {
        let s = entry.snapshot
        let color = Color(hex: s?.weekColor ?? "#a259ff")
        HStack(spacing: 14) {
            VStack(alignment: .leading, spacing: 2) {
                Label11(text: s.map { "Habits · \($0.habitsDone) of \($0.habitsDue)" } ?? "Habits")
                Spacer(minLength: 4)
                ForEach((s?.habits ?? []).prefix(4)) { HabitRow(habit: $0, color: color) }
            }
            Divider()
            VStack(alignment: .leading) {
                Text("This week").font(.system(size: 12, weight: .medium)).foregroundStyle(.secondary)
                HStack(spacing: 3) {
                    ForEach(0..<7, id: \.self) { i in
                        let f = (s?.week ?? []).indices.contains(i) ? s!.week[i] : -1
                        RoundedRectangle(cornerRadius: 3)
                            .fill(f >= 0.999 ? color : f > 0 ? color.opacity(0.4) : Color.secondary.opacity(0.25))
                            .frame(height: 10)
                    }
                }
                Spacer()
                Text("\(s?.monthPct ?? 0)%").font(.system(size: 20, weight: .semibold))
                Text("this month").font(.system(size: 12, weight: .medium)).foregroundStyle(.secondary)
            }
            .frame(width: 100)
        }
    }
}

struct OverviewView: View {
    let entry: Entry
    var body: some View {
        let s = entry.snapshot
        let color = Color(hex: s?.weekColor ?? "#a259ff")
        let habits = Array((s?.habits ?? []).prefix(6))
        VStack(alignment: .leading, spacing: 0) {
            HStack(spacing: 12) {
                Ring(pct: s?.pct ?? 0, line: 6).frame(width: 44, height: 44)
                VStack(alignment: .leading, spacing: 1) {
                    Text("\(s?.pct ?? 0)%").font(.system(size: 20, weight: .semibold))
                    Text(summary(s)).font(.system(size: 12, weight: .medium)).foregroundStyle(.secondary)
                }
                Spacer()
                Label11(text: "Compound")
            }
            HStack {
                VStack(alignment: .leading, spacing: 2) {
                    Label11(text: s?.next.map { "Up next · \($0.label)" } ?? "Up next")
                    Text(s?.next?.title ?? "No program pinned").font(.system(size: 15, weight: .semibold)).lineLimit(1)
                    Text(s?.next?.sub ?? "").font(.system(size: 12, weight: .medium)).foregroundStyle(.secondary).lineLimit(1)
                }
                Spacer()
                if let n = s?.next, let type = n.type, let id = n.id,
                   let url = URL(string: "compound://start/\(type)/\(id.addingPercentEncoding(withAllowedCharacters: .urlPathAllowed) ?? id)") {
                    Link(destination: url) {
                        Text("Start").font(.system(size: 12, weight: .semibold)).foregroundStyle(.white)
                            .padding(.horizontal, 12).padding(.vertical, 5)
                            .background(Capsule().fill(violet))
                    }
                }
            }
            .padding(12)
            .background(RoundedRectangle(cornerRadius: 14).fill(Color.secondary.opacity(0.12)))
            .padding(.top, 14)
            Label11(text: "Habits").padding(.top, 14)
            LazyVGrid(columns: [GridItem(.flexible(), spacing: 14), GridItem(.flexible())], spacing: 2) {
                ForEach(habits) { HabitRow(habit: $0, color: color) }
            }
            .padding(.top, 4)
            Spacer(minLength: 0)
            HStack {
                if let run = s?.lastRun, !run.isEmpty { Text("Last run · \(run)") }
                Spacer()
                Text(s?.weight ?? "")
            }
            .font(.system(size: 12, weight: .medium)).foregroundStyle(.secondary)
        }
        .widgetURL(URL(string: "compound://open/today"))
    }
}

// Lock screen
struct LockRingView: View {
    let entry: Entry
    var body: some View {
        Gauge(value: Double(entry.snapshot?.pct ?? 0), in: 0...100) {
            Text("Today")
        } currentValueLabel: {
            Text("\(entry.snapshot?.pct ?? 0)")
        }
        .gaugeStyle(.accessoryCircularCapacity)
        .widgetURL(URL(string: "compound://open/today"))
    }
}

struct LockNextView: View {
    let entry: Entry
    var body: some View {
        let n = entry.snapshot?.next
        VStack(alignment: .leading, spacing: 1) {
            Text("UP NEXT").font(.system(size: 11, weight: .semibold)).opacity(0.7)
            Text(n?.title ?? "No program").font(.system(size: 14, weight: .semibold)).lineLimit(1)
            Text(n.map { "\($0.label) · \($0.progressText)" } ?? "").font(.system(size: 12)).opacity(0.7).lineLimit(1)
        }
        .widgetURL(URL(string: "compound://open/today"))
    }
}

struct LockHabitsView: View {
    let entry: Entry
    var body: some View {
        ZStack {
            AccessoryWidgetBackground()
            VStack(spacing: 0) {
                Text("\(entry.snapshot?.habitsDone ?? 0)/\(entry.snapshot?.habitsDue ?? 0)").font(.system(size: 15, weight: .semibold))
                Text("habits").font(.system(size: 10, weight: .medium)).opacity(0.7)
            }
        }
        .widgetURL(URL(string: "compound://open/habits"))
    }
}

// MARK: - Widget definitions

struct TodayWidget: Widget {
    var body: some WidgetConfiguration {
        StaticConfiguration(kind: "CompoundToday", provider: Provider()) { entry in
            TodayView(entry: entry).containerBackground(.fill.tertiary, for: .widget)
        }
        .configurationDisplayName("Today")
        .description("Today's progress ring.")
        .supportedFamilies([.systemSmall])
    }
}

struct NextWidget: Widget {
    var body: some WidgetConfiguration {
        StaticConfiguration(kind: "CompoundNext", provider: Provider()) { entry in
            NextView(entry: entry).containerBackground(.fill.tertiary, for: .widget)
        }
        .configurationDisplayName("Up next")
        .description("Your next workout and this week's progress.")
        .supportedFamilies([.systemSmall])
    }
}

struct HabitsWidget: Widget {
    var body: some WidgetConfiguration {
        StaticConfiguration(kind: "CompoundHabits", provider: Provider()) { entry in
            HabitsView(entry: entry).containerBackground(.fill.tertiary, for: .widget)
        }
        .configurationDisplayName("Habits")
        .description("Tick off today's habits without opening the app.")
        .supportedFamilies([.systemMedium])
    }
}

struct OverviewWidget: Widget {
    var body: some WidgetConfiguration {
        StaticConfiguration(kind: "CompoundOverview", provider: Provider()) { entry in
            OverviewView(entry: entry).containerBackground(.fill.tertiary, for: .widget)
        }
        .configurationDisplayName("Compound")
        .description("Today at a glance: ring, next workout, habits.")
        .supportedFamilies([.systemLarge])
    }
}

struct LockRingWidget: Widget {
    var body: some WidgetConfiguration {
        StaticConfiguration(kind: "CompoundLockRing", provider: Provider()) { entry in
            LockRingView(entry: entry).containerBackground(.clear, for: .widget)
        }
        .configurationDisplayName("Today ring")
        .description("Today's progress on the lock screen.")
        .supportedFamilies([.accessoryCircular])
    }
}

struct LockNextWidget: Widget {
    var body: some WidgetConfiguration {
        StaticConfiguration(kind: "CompoundLockNext", provider: Provider()) { entry in
            LockNextView(entry: entry).containerBackground(.clear, for: .widget)
        }
        .configurationDisplayName("Up next")
        .description("Your next workout on the lock screen.")
        .supportedFamilies([.accessoryRectangular])
    }
}

struct LockHabitsWidget: Widget {
    var body: some WidgetConfiguration {
        StaticConfiguration(kind: "CompoundLockHabits", provider: Provider()) { entry in
            LockHabitsView(entry: entry).containerBackground(.clear, for: .widget)
        }
        .configurationDisplayName("Habits")
        .description("Habits done today, on the lock screen.")
        .supportedFamilies([.accessoryCircular])
    }
}

@main
struct CompoundWidgetsBundle: WidgetBundle {
    var body: some Widget {
        TodayWidget()
        NextWidget()
        HabitsWidget()
        OverviewWidget()
        LockRingWidget()
        LockNextWidget()
        LockHabitsWidget()
    }
}
