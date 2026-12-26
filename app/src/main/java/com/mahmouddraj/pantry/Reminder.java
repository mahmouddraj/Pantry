package com.mahmouddraj.pantry;

import android.app.AlarmManager;
import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.util.AtomicFile;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.File;
import java.nio.charset.StandardCharsets;
import java.time.LocalDate;
import java.time.ZonedDateTime;
import java.util.ArrayList;
import java.util.List;

/** Daily notifications: dinner tonight, and what to defrost or marinate for tomorrow. */
public class Reminder extends BroadcastReceiver {
    private static final String SHOW = "com.mahmouddraj.pantry.DINNER";

    private static final String THAW = "com.mahmouddraj.pantry.DEFROST";
    private static final int THAW_HOUR = 20;
    private static final String MARINATE = "com.mahmouddraj.pantry.MARINATE";

    static void schedule(Context context) {
        SharedPreferences settings = context.getSharedPreferences("sync", Context.MODE_PRIVATE);
        String hour = settings.getString("remind", "");
        set(context, 0, SHOW, hour.isEmpty() ? -1 : Integer.parseInt(hour));
        set(context, 2, THAW, settings.getString("defrost", "").isEmpty() ? -1 : THAW_HOUR);
        String marinate = settings.getString("marinate", "");
        set(context, 3, MARINATE, marinate.isEmpty() ? -1 : Integer.parseInt(marinate));
    }

    // Sets the next alarm for an hour of the day, or cancels it if the hour is -1.
    private static void set(Context context, int request, String action, int hour) {
        AlarmManager alarms = context.getSystemService(AlarmManager.class);
        PendingIntent intent = PendingIntent.getBroadcast(context, request,
                new Intent(context, Reminder.class).setAction(action),
                PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
        alarms.cancel(intent);
        if (hour < 0) return;
        ZonedDateTime next = ZonedDateTime.now().withHour(hour).withMinute(0).withSecond(0).withNano(0);
        if (!next.isAfter(ZonedDateTime.now())) next = next.plusDays(1);
        alarms.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, next.toInstant().toEpochMilli(), intent);
    }

    // Also runs after a restart or an update, which clear alarms.
    @Override
    public void onReceive(Context context, Intent intent) {
        if (SHOW.equals(intent.getAction())) show(context, SHOW);
        if (THAW.equals(intent.getAction())) show(context, THAW);
        if (MARINATE.equals(intent.getAction())) show(context, MARINATE);
        schedule(context);
    }

    private void show(Context context, String action) {
        boolean thaw = THAW.equals(action);
        boolean marinate = MARINATE.equals(action);
        try {
            // Which recipes need marinating, as the app last worked it out.
            String ahead = context.getSharedPreferences("sync", Context.MODE_PRIVATE).getString("ahead", "[]");
            JSONArray ids = new JSONArray(ahead.isEmpty() ? "[]" : ahead);
            List<String> marinades = new ArrayList<>();
            for (int i = 0; i < ids.length(); i++) marinades.add(ids.getString(i));
            byte[] data = new AtomicFile(new File(context.getFilesDir(), "recipes.json")).readFully();
            JSONArray records = new JSONArray(new String(data, StandardCharsets.UTF_8));
            String day = LocalDate.now().plusDays(thaw || marinate ? 1 : 0).toString();
            List<String> dinners = new ArrayList<>();
            for (int i = 0; i < records.length(); i++) {
                JSONObject record = records.getJSONObject(i);
                if ("meal".equals(record.optString("kind")) && !record.has("of") && !record.optBoolean("deleted")
                        && day.equals(record.optString("date"))
                        && (thaw ? !record.optString("freezerId").isEmpty() && !record.optBoolean("used")
                                : marinate ? record.optString("freezerId").isEmpty() && record.optString("leftoverOf").isEmpty()
                                        && marinades.contains(record.optString("recipeId"))
                                : !record.optBoolean("lunch"))) {
                    String title = record.optString("title");
                    dinners.add(thaw ? title.replaceFirst("^From freezer: ", "") : title);
                }
            }
            if (dinners.isEmpty()) return;
            NotificationManager manager = context.getSystemService(NotificationManager.class);
            manager.createNotificationChannel(new NotificationChannel("dinner", "Dinner reminder",
                    NotificationManager.IMPORTANCE_DEFAULT));
            PendingIntent open = PendingIntent.getActivity(context, 1, new Intent(context, MainActivity.class),
                    PendingIntent.FLAG_IMMUTABLE);
            manager.notify(marinate ? 3 : thaw ? 2 : 1, new Notification.Builder(context, "dinner")
                    .setSmallIcon(android.R.drawable.ic_popup_reminder)
                    .setContentTitle(marinate ? "Marinate today for tomorrow"
                            : thaw ? "Take out of the freezer for tomorrow" : "Tonight's dinner")
                    .setContentText(String.join(", ", dinners))
                    .setContentIntent(open)
                    .setAutoCancel(true)
                    .build());
        } catch (Exception e) {
            android.util.Log.w("Pantry", "Reminder failed", e);
        }
    }
}
