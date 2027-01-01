package com.hishabdaily.app.google;

import android.app.Activity;
import android.content.Intent;
import android.content.IntentSender;
import android.net.Uri;
import android.os.CancellationSignal;
import android.util.Log;

import androidx.core.content.ContextCompat;
import androidx.credentials.Credential;
import androidx.credentials.CredentialManager;
import androidx.credentials.CredentialManagerCallback;
import androidx.credentials.CustomCredential;
import androidx.credentials.GetCredentialRequest;
import androidx.credentials.GetCredentialResponse;
import androidx.credentials.exceptions.GetCredentialException;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.google.android.gms.auth.api.identity.AuthorizationRequest;
import com.google.android.gms.auth.api.identity.AuthorizationResult;
import com.google.android.gms.auth.api.identity.BeginSignInRequest;
import com.google.android.gms.auth.api.identity.BeginSignInResult;
import com.google.android.gms.auth.api.identity.Identity;
import com.google.android.gms.auth.api.identity.SignInCredential;
import com.google.android.gms.common.api.Scope;
import com.google.android.libraries.identity.googleid.GetGoogleIdOption;
import com.google.android.libraries.identity.googleid.GoogleIdTokenCredential;

import java.util.Collections;
import java.util.concurrent.Executor;

/**
 * নেটিভ Google অ্যাকাউন্ট বাছাই + Drive অনুমতি।
 *
 * - সাইন-ইন: প্রথমে Credential Manager চেষ্টা; ব্যর্থ হলে Identity SignInClient
 *   (One Tap) fallback — ডিভাইসে লগইন করা Google অ্যাকাউন্টের নেটিভ শিট দেখায়।
 * - Drive: Google Identity Services AuthorizationClient → drive.file access token।
 */
@CapacitorPlugin(name = "GoogleAuth", requestCodes = { GoogleAuthPlugin.REQ_DRIVE, GoogleAuthPlugin.REQ_SIGN_IN })
public class GoogleAuthPlugin extends Plugin {
    private static final String TAG = "GoogleAuth";
    static final int REQ_DRIVE = 9021;
    static final int REQ_SIGN_IN = 9022;
    private static final String DRIVE_SCOPE = "https://www.googleapis.com/auth/drive.file";

    private PluginCall pendingDriveCall;
    private PluginCall pendingSignInCall;

    @PluginMethod
    public void isAvailable(PluginCall call) {
        JSObject ret = new JSObject();
        ret.put("available", true);
        ret.put("platform", "android");
        call.resolve(ret);
    }

    @PluginMethod
    public void signIn(PluginCall call) {
        final String serverClientId = call.getString("serverClientId");
        if (serverClientId == null || serverClientId.trim().isEmpty()) {
            call.reject("NO_CLIENT_ID", "Google Web Client ID সেট করা নেই।");
            return;
        }
        final Activity activity = getActivity();
        if (activity == null) {
            call.reject("NO_ACTIVITY", "অ্যাক্টিভিটি পাওয়া যায়নি।");
            return;
        }
        if (pendingSignInCall != null) {
            call.reject("IN_PROGRESS", "সাইন-ইন চলছে।");
            return;
        }
        pendingSignInCall = call;
        // প্রথমে Credential Manager, না হলে One Tap fallback
        tryCredentialManager(activity, serverClientId.trim());
    }

    private void tryCredentialManager(Activity activity, String serverClientId) {
        try {
            GetGoogleIdOption googleIdOption = new GetGoogleIdOption.Builder()
                    .setFilterByAuthorizedAccounts(false)
                    .setServerClientId(serverClientId)
                    .setAutoSelectEnabled(false)
                    .build();

            GetCredentialRequest request = new GetCredentialRequest.Builder()
                    .addCredentialOption(googleIdOption)
                    .build();

            CredentialManager credentialManager = CredentialManager.create(activity);
            Executor executor = ContextCompat.getMainExecutor(activity);

            credentialManager.getCredentialAsync(
                    activity,
                    request,
                    (CancellationSignal) null,
                    executor,
                    new CredentialManagerCallback<GetCredentialResponse, GetCredentialException>() {
                        @Override
                        public void onResult(GetCredentialResponse result) {
                            try {
                                JSObject data = extractCredential(result);
                                resolveSignIn(data);
                            } catch (Exception e) {
                                Log.e(TAG, "credential parse failed", e);
                                // fallback to One Tap
                                tryOneTap(activity, serverClientId);
                            }
                        }

                        @Override
                        public void onError(GetCredentialException e) {
                            Log.w(TAG, "credential manager failed, trying one-tap", e);
                            tryOneTap(activity, serverClientId);
                        }
                    }
            );
        } catch (Exception e) {
            Log.e(TAG, "credential manager unavailable, trying one-tap", e);
            tryOneTap(activity, serverClientId);
        }
    }

    private void tryOneTap(Activity activity, String serverClientId) {
        try {
            BeginSignInRequest request = BeginSignInRequest.builder()
                    .setGoogleIdTokenRequestOptions(
                            BeginSignInRequest.GoogleIdTokenRequestOptions.builder()
                                    .setSupported(true)
                                    .setServerClientId(serverClientId)
                                    .setFilterByAuthorizedAccounts(false)
                                    .build()
                    )
                    .setAutoSelectEnabled(false)
                    .build();

            Identity.getSignInClient(activity).beginSignIn(request)
                    .addOnSuccessListener(activity, (BeginSignInResult result) -> {
                        try {
                            activity.startIntentSenderForResult(
                                    result.getPendingIntent().getIntentSender(),
                                    REQ_SIGN_IN,
                                    null,
                                    0,
                                    0,
                                    0,
                                    null
                            );
                        } catch (IntentSender.SendIntentException e) {
                            rejectSignIn("SIGN_IN_FAILED", safeMessage(e));
                        }
                    })
                    .addOnFailureListener(activity, (Exception e) -> {
                        Log.w(TAG, "one-tap failed", e);
                        rejectSignIn("SIGN_IN_FAILED", safeMessage(e));
                    });
        } catch (Exception e) {
            Log.e(TAG, "one-tap unavailable", e);
            rejectSignIn("SIGN_IN_FAILED", safeMessage(e));
        }
    }

    private static JSObject extractCredential(GetCredentialResponse result) {
        Credential credential = result == null ? null : result.getCredential();
        if (!(credential instanceof CustomCredential)
                || !GoogleIdTokenCredential.TYPE_GOOGLE_ID_TOKEN_CREDENTIAL.equals(credential.getType())) {
            throw new IllegalStateException("Google অ্যাকাউন্ট পাওয়া যায়নি।");
        }
        GoogleIdTokenCredential google = GoogleIdTokenCredential.createFrom(
                ((CustomCredential) credential).getData()
        );
        JSObject data = new JSObject();
        data.put("idToken", nullToEmpty(google.getIdToken()));
        data.put("email", nullToEmpty(google.getId()));
        data.put("name", nullToEmpty(google.getDisplayName()));
        Uri photo = google.getProfilePictureUri();
        data.put("photo", photo == null ? "" : photo.toString());
        return data;
    }

    /** Drive-এর জন্য access token — আগে অনুমতি থাকলে কোনো UI দেখায় না। */
    @PluginMethod
    public void driveToken(PluginCall call) {
        final Activity activity = getActivity();
        if (activity == null) {
            call.reject("NO_ACTIVITY", "অ্যাক্টিভিটি পাওয়া যায়নি।");
            return;
        }
        if (pendingDriveCall != null) {
            call.reject("IN_PROGRESS", "Drive অনুমতি চলছে।");
            return;
        }
        pendingDriveCall = call;
        try {
            AuthorizationRequest request = AuthorizationRequest.builder()
                    .setRequestedScopes(Collections.singletonList(new Scope(DRIVE_SCOPE)))
                    .build();

            Identity.getAuthorizationClient(activity)
                    .authorize(request)
                    .addOnSuccessListener(result -> {
                        if (result != null && result.hasResolution() && result.getPendingIntent() != null) {
                            try {
                                activity.startIntentSenderForResult(
                                        result.getPendingIntent().getIntentSender(),
                                        REQ_DRIVE,
                                        null,
                                        0,
                                        0,
                                        0,
                                        null
                                );
                            } catch (IntentSender.SendIntentException e) {
                                rejectPending("AUTH_FAILED", safeMessage(e));
                            }
                            return;
                        }
                        finishDrive(result);
                    })
                    .addOnFailureListener(e -> {
                        Log.w(TAG, "drive authorization failed", e);
                        rejectPending("AUTH_FAILED", safeMessage(e));
                    });
        } catch (Exception e) {
            Log.e(TAG, "driveToken failed", e);
            rejectPending("AUTH_FAILED", safeMessage(e));
        }
    }

    @Override
    protected void handleOnActivityResult(int requestCode, int resultCode, Intent data) {
        if (requestCode == REQ_DRIVE) {
            Activity activity = getActivity();
            if (activity == null || pendingDriveCall == null) return;
            try {
                AuthorizationResult result = Identity.getAuthorizationClient(activity)
                        .getAuthorizationResultFromIntent(data);
                finishDrive(result);
            } catch (Exception e) {
                Log.e(TAG, "drive result failed", e);
                rejectPending("AUTH_FAILED", safeMessage(e));
            }
            return;
        }

        if (requestCode == REQ_SIGN_IN) {
            Activity activity = getActivity();
            if (activity == null || pendingSignInCall == null) return;
            try {
                SignInCredential credential = Identity.getSignInClient(activity).getSignInCredentialFromIntent(data);
                String idToken = credential.getGoogleIdToken();
                if (idToken == null || idToken.isEmpty()) {
                    rejectSignIn("BAD_CREDENTIAL", "Google ID token পাওয়া যায়নি।");
                    return;
                }
                JSObject ret = new JSObject();
                ret.put("idToken", idToken);
                ret.put("email", nullToEmpty(credential.getId()));
                ret.put("name", nullToEmpty(credential.getDisplayName()));
                Uri photo = credential.getProfilePictureUri();
                ret.put("photo", photo == null ? "" : photo.toString());
                resolveSignIn(ret);
            } catch (Exception e) {
                Log.e(TAG, "one-tap result failed", e);
                rejectSignIn("SIGN_IN_FAILED", safeMessage(e));
            }
        }
    }

    private void finishDrive(AuthorizationResult result) {
        String token = result == null ? null : result.getAccessToken();
        if (token == null || token.isEmpty()) {
            rejectPending("NO_TOKEN", "Drive অনুমতি পাওয়া যায়নি।");
            return;
        }
        JSObject ret = new JSObject();
        ret.put("accessToken", token);
        ret.put("expiresIn", 3600);
        PluginCall call = pendingDriveCall;
        pendingDriveCall = null;
        if (call != null) call.resolve(ret);
    }

    private void resolveSignIn(JSObject data) {
        PluginCall call = pendingSignInCall;
        pendingSignInCall = null;
        if (call != null) call.resolve(data);
    }

    private void rejectSignIn(String code, String message) {
        PluginCall call = pendingSignInCall;
        pendingSignInCall = null;
        if (call != null) call.reject(code, message);
    }

    private void rejectPending(String code, String message) {
        PluginCall call = pendingDriveCall;
        pendingDriveCall = null;
        if (call != null) call.reject(code, message);
    }

    private static String safeMessage(Exception e) {
        String msg = e == null ? null : e.getMessage();
        return msg == null || msg.isEmpty() ? "Google সাইন-ইন ব্যর্থ হয়েছে।" : msg;
    }

    private static String nullToEmpty(String value) {
        return value == null ? "" : value;
    }
}
