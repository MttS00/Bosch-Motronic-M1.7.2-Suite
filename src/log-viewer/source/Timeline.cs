using System;
using System.Collections.Generic;
using System.Drawing;
using System.Drawing.Drawing2D;
using System.Globalization;
using System.Windows.Forms;

internal sealed class Timeline : Control
{
    private const int LeftMargin = 66;
    private const int RightMargin = 19;
    private const int TopMargin = 12;
    private const int LaneMinimum = 139;
    private const int BottomMargin = 40;
    private static readonly Color Ink = Color.FromArgb(22, 38, 48);
    private static readonly Color Muted = Color.FromArgb(79, 99, 111);
    private static readonly Color Grid = Color.FromArgb(219, 230, 235);
    private static readonly Color Amber = Color.FromArgb(138, 72, 10);
    private static readonly Color[] Colors = {
        Color.FromArgb(6, 112, 121), Color.FromArgb(163, 62, 40),
        Color.FromArgb(75, 67, 144), Color.FromArgb(47, 105, 54),
        Color.FromArgb(143, 59, 114), Color.FromArgb(50, 92, 163)
    };

    private readonly List<Signal> signals = new List<Signal>();
    private double total = 1;
    private double first;
    private double last = 1;
    private double? cursorSeconds;
    private int dragStart;
    private double dragTime;
    private bool dragging;

    internal Timeline()
    {
        DoubleBuffered = true;
        ResizeRedraw = true;
        BackColor = Color.White;
        Font = new Font("Segoe UI", 9);
        Cursor = Cursors.Cross;
        TabStop = true;
    }

    internal int MinimumPlotHeight
    {
        get { return Math.Max(142, TopMargin + BottomMargin + signals.Count * LaneMinimum); }
    }

    internal void UpdateSignals(IEnumerable<Signal> selected, double duration, bool reset)
    {
        signals.Clear();
        signals.AddRange(selected);
        total = Math.Max(1, duration);
        if (reset) ResetView();
        else SetWindow(first, last - first);
        Invalidate();
    }

    internal void ResetView()
    {
        SetWindow(0, total);
        cursorSeconds = null;
        Invalidate();
    }

    private void SetWindow(double start, double span)
    {
        span = Math.Min(total, Math.Max(0.25, span));
        first = Math.Min(total - span, Math.Max(0, start));
        last = first + span;
    }

    private int PlotWidth
    {
        get { return Math.Max(1, Width - LeftMargin - RightMargin); }
    }

    private double SecondsAt(int x)
    {
        double fraction = Math.Max(0, Math.Min(1, (x - LeftMargin) / (double)PlotWidth));
        return first + fraction * (last - first);
    }

    private float X(double seconds)
    {
        return LeftMargin + (float)((seconds - first) / (last - first) * PlotWidth);
    }

    protected override void OnPaint(PaintEventArgs e)
    {
        base.OnPaint(e);
        Graphics g = e.Graphics;
        g.SmoothingMode = SmoothingMode.AntiAlias;
        if (signals.Count == 0)
        {
            TextRenderer.DrawText(g, "Seleziona un canale per visualizzare il grafico.", Font, new Point(24, 30), Muted);
            return;
        }

        int height = Math.Max(LaneMinimum, (Height - TopMargin - BottomMargin) / signals.Count);
        for (int i = 0; i < signals.Count; i++)
        {
            int y = TopMargin + i * height;
            if (y + height < e.ClipRectangle.Top || y > e.ClipRectangle.Bottom) continue;
            DrawLane(g, signals[i], y, height, Colors[i % Colors.Length]);
        }
        int axis = TopMargin + signals.Count * height;
        for (int tick = 0; tick <= 5; tick++)
        {
            double seconds = first + (last - first) * tick / 5;
            string label = seconds.ToString("0.##", CultureInfo.CurrentCulture) + " s";
            Size size = TextRenderer.MeasureText(g, label, Font);
            TextRenderer.DrawText(g, label, Font, new Point((int)X(seconds) - size.Width / 2, axis + 1), Muted);
        }
        TextRenderer.DrawText(g, "Tempo dall'inizio della registrazione", Font, new Point(LeftMargin, axis + 21), Muted);
    }

    private void DrawLane(Graphics g, Signal signal, int y, int height, Color color)
    {
        Rectangle area = new Rectangle(LeftMargin, y + 32, PlotWidth, height - 46);
        string title = signal.Label;
        if (!String.IsNullOrEmpty(signal.Unit)) title += " [" + signal.Unit + "]";
        if (signal.Unverified) title += " · valore da verificare";
        TextRenderer.DrawText(g, title, Font, new Point(LeftMargin, y + 3), signal.Unverified ? Amber : Ink);

        int start = signal.LowerBound(first);
        int end = signal.LowerBound(last);
        while (end < signal.Samples.Count && signal.Samples[end].Seconds <= last) end++;
        double minimum = Double.PositiveInfinity, maximum = Double.NegativeInfinity;
        for (int i = start; i < end; i++)
        {
            double? value = signal.Samples[i].Value;
            if (!value.HasValue) continue;
            minimum = Math.Min(minimum, value.Value);
            maximum = Math.Max(maximum, value.Value);
        }

        using (Pen grid = new Pen(Grid))
        using (Pen trace = new Pen(color, 1.65f))
        using (Brush marker = new SolidBrush(color))
        {
            g.DrawRectangle(grid, area);
            for (int i = 1; i < 5; i++)
            {
                float x = area.Left + area.Width * i / 5f;
                g.DrawLine(grid, x, area.Top, x, area.Bottom);
            }
            if (Double.IsPositiveInfinity(minimum))
            {
                TextRenderer.DrawText(g, "Nessun campione valido in questo intervallo.", Font, new Point(area.Left + 8, area.Top + 8), Muted);
                return;
            }

            double padding = maximum == minimum ? Math.Max(0.1, Math.Abs(maximum) * 0.06) : (maximum - minimum) * 0.08;
            double low = minimum - padding, high = maximum + padding;
            for (int tick = 0; tick <= 2; tick++)
            {
                double value = high - (high - low) * tick / 2;
                float yy = Y(area, low, high, value);
                if (tick == 1) g.DrawLine(grid, area.Left, yy, area.Right, yy);
                TextRenderer.DrawText(g, value.ToString("0.###", CultureInfo.CurrentCulture), Font,
                    new Rectangle(1, (int)yy - 8, LeftMargin - 8, 19), Muted, TextFormatFlags.Right);
            }

            GraphicsState state = g.Save();
            g.SetClip(area, CombineMode.Intersect);
            PointF? previous = null;
            for (int i = Math.Max(0, start - 1); i < Math.Min(signal.Samples.Count, end + 1); i++)
            {
                Sample item = signal.Samples[i];
                if (!item.Value.HasValue) { previous = null; continue; }

                PointF point = new PointF(X(item.Seconds), Y(area, low, high, item.Value.Value));
                if (previous.HasValue) g.DrawLine(trace, previous.Value, point);
                if (end - start < 100) g.FillEllipse(marker, point.X - 2, point.Y - 2, 4, 4);
                previous = point;
            }

            Sample? nearest = null;
            if (cursorSeconds.HasValue)
            {
                float x = X(cursorSeconds.Value);
                using (Pen cross = new Pen(Muted)) g.DrawLine(cross, x, area.Top, x, area.Bottom);
                int next = signal.LowerBound(cursorSeconds.Value);
                int index = Math.Min(next, end - 1);
                if (index > start && Math.Abs(signal.Samples[index - 1].Seconds - cursorSeconds.Value) <
                    Math.Abs(signal.Samples[index].Seconds - cursorSeconds.Value)) index--;
                if (index >= start && index < end) nearest = signal.Samples[index];

                if (nearest.HasValue && nearest.Value.Value.HasValue)
                {
                    float pointX = X(nearest.Value.Seconds);
                    float pointY = Y(area, low, high, nearest.Value.Value.Value);
                    g.FillEllipse(marker, pointX - 4, pointY - 4, 8, 8);
                }
            }
            g.Restore(state);

            if (nearest.HasValue)
            {
                Sample sample = nearest.Value;
                string detail = sample.Seconds.ToString("0.000", CultureInfo.CurrentCulture) + " s · " +
                    (sample.Value.HasValue ? sample.Value.Value.ToString("0.#####", CultureInfo.CurrentCulture) : "dato assente");
                Rectangle caption = new Rectangle(area.Left, y + 3, area.Width, 20);
                TextRenderer.DrawText(g, detail, Font, caption, Muted, TextFormatFlags.Right);
            }
        }
    }

    private static float Y(Rectangle area, double low, double high, double value)
    {
        return area.Bottom - (float)((value - low) / (high - low) * area.Height);
    }

    protected override void OnMouseWheel(MouseEventArgs e)
    {
        base.OnMouseWheel(e);
        double anchor = SecondsAt(e.X);
        double fraction = (anchor - first) / (last - first);
        double span = Math.Min(total, Math.Max(0.25, (last - first) * Math.Pow(0.8, e.Delta / 120.0)));
        SetWindow(anchor - span * fraction, span);
        cursorSeconds = SecondsAt(e.X);
        Invalidate();
    }

    protected override void OnMouseDown(MouseEventArgs e)
    {
        base.OnMouseDown(e);
        if (e.Button != MouseButtons.Left) return;
        Focus();
        dragging = true;
        Capture = true;
        dragStart = e.X;
        dragTime = first;
        cursorSeconds = SecondsAt(e.X);
        Invalidate();
    }

    protected override void OnMouseMove(MouseEventArgs e)
    {
        base.OnMouseMove(e);
        if (dragging) SetWindow(dragTime - (e.X - dragStart) * (last - first) / PlotWidth, last - first);
        cursorSeconds = SecondsAt(e.X);
        Invalidate();
    }

    protected override void OnMouseUp(MouseEventArgs e)
    {
        base.OnMouseUp(e);
        if (e.Button == MouseButtons.Left) { dragging = false; Capture = false; }
    }

    protected override void OnMouseCaptureChanged(EventArgs e)
    {
        base.OnMouseCaptureChanged(e);
        if (!Capture) dragging = false;
    }

    protected override void OnMouseLeave(EventArgs e)
    {
        base.OnMouseLeave(e);
        if (!dragging) { cursorSeconds = null; Invalidate(); }
    }
}
