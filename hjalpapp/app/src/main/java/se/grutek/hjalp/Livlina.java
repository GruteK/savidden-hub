package se.grutek.hjalp;

import android.app.job.JobInfo;
import android.app.job.JobParameters;
import android.app.job.JobScheduler;
import android.app.job.JobService;
import android.content.ComponentName;
import android.content.Context;
import android.util.Log;

/**
 * Startar Hjalp igen om den inte är igång. OxygenOS stänger appar i bakgrunden, även förgrundstjänster. Larmet i Hjalp räcker
 * oftast, det här är reserven: jobbet ligger kvar i systemet även när appen är borta och efter en omstart.
 */
public class Livlina extends JobService {
    static void satt(Context c) {
        JobScheduler s = c.getSystemService(JobScheduler.class);
        if (s.getPendingJob(1) == null) s.schedule(new JobInfo.Builder(1, new ComponentName(c, Livlina.class)).setPeriodic(15 * 60000).setPersisted(true).build());
    }

    @Override public boolean onStartJob(JobParameters p) {
        try { Hjalp.starta(this); } catch (Exception e) { Log.w("Fjarrhjalp", "Kunde inte starta: " + e); }
        return false;
    }

    @Override public boolean onStopJob(JobParameters p) { return false; }
}
