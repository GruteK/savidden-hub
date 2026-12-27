package se.grutek.savidden;

import android.app.Application;

/** Android startar appen i bakgrunden när en push kommer. Då måste Firebase redan vara inställt. */
public class Appen extends Application {
    @Override public void onCreate() { super.onCreate(); Brand.starta(this); }
}
