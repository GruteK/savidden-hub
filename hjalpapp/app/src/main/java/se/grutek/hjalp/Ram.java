package se.grutek.hjalp;

import android.content.Context;
import android.graphics.Canvas;
import android.graphics.Color;
import android.graphics.Paint;
import android.graphics.PixelFormat;
import android.hardware.display.DisplayManager;
import android.os.Build;
import android.view.Display;
import android.view.Gravity;
import android.view.RoundedCorner;
import android.view.View;
import android.view.WindowManager;

import java.util.List;

/**
 * Ringen runt hela skärmen (Niklas 2026-12-26): röd medan någon hjälper till, orange medan trådlös felsökning är på. Åtta små fönster längs kanterna i stället för ett
 * stort: appar som bank-id tar inte emot tryck där en annan apps fönster ligger över, även om fönstret är genomskinligt.
 */
final class Ram extends View {
    private static final int V = Gravity.LEFT, O = Gravity.TOP, H = Gravity.RIGHT, N = Gravity.BOTTOM;
    private static final int[] DELAR = { O, N, V, H, O | V, O | H, N | V, N | H };
    private final int del, tjock, rund;
    private final Paint penna = new Paint(Paint.ANTI_ALIAS_FLAG);

    private Ram(Context c, int del, int tjock, int rund, int farg) {
        super(c);
        this.del = del; this.tjock = tjock; this.rund = rund;
        penna.setColor(farg);
        penna.setStyle(Paint.Style.STROKE);
        penna.setStrokeWidth(tjock);
    }

    static final int ROD = Color.parseColor("#FF3B30"), ORANGE = Color.parseColor("#F2853A");

    static void visa(Context c, WindowManager w, List<View> vyer, int farg) {
        int tjock = Math.round(5 * c.getResources().getDisplayMetrics().density), rund = rundning(c);
        for (int del : DELAR) {
            boolean vagrat = (del & Gravity.VERTICAL_GRAVITY_MASK) != 0, horn = vagrat && (del & Gravity.HORIZONTAL_GRAVITY_MASK) != 0;
            if (horn && rund <= tjock) continue;
            WindowManager.LayoutParams p = Remsa.fonster(horn ? rund : vagrat ? -1 : tjock, horn ? rund : vagrat ? tjock : -1, del);
            p.flags |= WindowManager.LayoutParams.FLAG_LAYOUT_NO_LIMITS;
            p.setFitInsetsTypes(0);   // ända ut, även bakom statusraden och kameran
            p.layoutInDisplayCutoutMode = WindowManager.LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_ALWAYS;
            View v = new Ram(c, del, tjock, rund, farg);
            w.addView(v, p);
            vyer.add(v);
        }
    }

    /** Skärmens rundade hörn, så att ringen följer dem. */
    private static int rundning(Context c) {
        if (Build.VERSION.SDK_INT < 31) return 0;
        Display d = c.getSystemService(DisplayManager.class).getDisplay(Display.DEFAULT_DISPLAY);
        int r = 0;
        for (int i = 0; i < 4; i++) { RoundedCorner h = d.getRoundedCorner(i); if (h != null) r = Math.max(r, h.getRadius()); }
        return r;
    }

    @Override protected void onDraw(Canvas k) {
        float b = getWidth(), h = getHeight(), m = tjock / 2f, r = rund <= tjock ? 0 : rund;
        if (del == O || del == N) k.drawLine(r, m, b - r, m, penna);
        else if (del == V || del == H) k.drawLine(m, r, m, h - r, penna);
        else {
            // Ritas som hörnet uppe till vänster och speglas
            k.scale((del & Gravity.HORIZONTAL_GRAVITY_MASK) == H ? -1 : 1, (del & Gravity.VERTICAL_GRAVITY_MASK) == N ? -1 : 1, b / 2, h / 2);
            k.drawArc(m, m, 2 * r - m, 2 * r - m, 180, 90, false, penna);
        }
    }
}
