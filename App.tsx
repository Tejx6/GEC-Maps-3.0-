
import React, { useState, useEffect } from 'react';
import { BrowserRouter as Router, Routes, Route, Navigate } from 'react-router-dom';
import {
    onAuthStateChanged,
    createUserWithEmailAndPassword,
    signInWithEmailAndPassword,
    signOut as firebaseSignOut,
    updateProfile,
    reauthenticateWithCredential,
    EmailAuthProvider,
    updatePassword
} from 'firebase/auth';
import { doc, setDoc, getDoc, onSnapshot, collection, addDoc, deleteDoc, query, writeBatch } from 'firebase/firestore';
import { auth, db } from './firebase';
import type { Location, Event, User, Coords, Review, Faculty, Notice } from './types';

import ClassicApp from './ClassicApp';
import FuturisticApp from './FuturisticApp';
import AuthModal from './components/AuthModal';
import AdminSettingsModal from './components/AdminSettingsModal';

const mapFirestoreDocToLocation = (doc: any): Location => {
    const data = doc.data();
    return {
        id: doc.id,
        name: data.name,
        description: data.description,
        position: { x: data.x, y: data.y },
        streetViewImage: data.streetViewImage || null,
        iconId: data.iconId || 'main', // FIX: Guarantees a fallback iconId
        reviews: [], faculty: [], notices: [],
    };
};

const App: React.FC = () => {
    const [viewMode, setViewMode] = useState('classic');
    const [locations, setLocations] = useState<Location[]>([]);
    const [events, setEvents] = useState<Event[]>([]);
    const [user, setUser] = useState<User | null>(null);
    const [isAuthModalOpen, setAuthModalOpen] = useState(false);
    const [isAdminSettingsModalOpen, setAdminSettingsModalOpen] = useState(false);
    const [isLoading, setIsLoading] = useState(true);

    useEffect(() => {
        const unsubscribeLocations = onSnapshot(query(collection(db, "locations")), (snapshot) => {
            const data = snapshot.docs.map(mapFirestoreDocToLocation);
            setLocations(data);
            if (isLoading) setIsLoading(false);
        }, (error) => {
            console.error("Error fetching locations:", error);
            setIsLoading(false);
        });

        const unsubscribeEvents = onSnapshot(query(collection(db, "events")), (snapshot) => {
            const data = snapshot.docs.map(doc => ({ id: doc.id, ...doc.data(), position: { x: doc.data().x, y: doc.data().y } })) as Event[];
            setEvents(data);
        });

        const unsubscribeAuth = onAuthStateChanged(auth, async (firebaseUser) => {
            if (firebaseUser) {
                const userDocRef = doc(db, "users", firebaseUser.uid);
                const userDocSnap = await getDoc(userDocRef);
                if (userDocSnap.exists()) {
                    setUser({ uid: firebaseUser.uid, ...userDocSnap.data() } as User);
                } else {
                    await firebaseSignOut(auth);
                    setUser(null);
                }
            } else {
                setUser(null);
            }
            if (isLoading) setIsLoading(false);
        });

        return () => {
            unsubscribeLocations();
            unsubscribeEvents();
            unsubscribeAuth();
        };
    }, []);

    useEffect(() => {
        if (!locations.length) return;
        const unsubscribers = locations.flatMap(location => [
            onSnapshot(collection(db, `locations/${location.id}/reviews`), snapshot => {
                const data = snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() })) as Review[];
                setLocations(curr => curr.map(loc => loc.id === location.id ? { ...loc, reviews: data } : loc));
            }),
            onSnapshot(collection(db, `locations/${location.id}/faculty`), snapshot => {
                const data = snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() })) as Faculty[];
                setLocations(curr => curr.map(loc => loc.id === location.id ? { ...loc, faculty: data } : loc));
            }),
            onSnapshot(collection(db, `locations/${location.id}/notices`), snapshot => {
                const data = snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() })) as Notice[];
                setLocations(curr => curr.map(loc => loc.id === location.id ? { ...loc, notices: data } : loc));
            }),
        ]);
        return () => unsubscribers.forEach(unsub => unsub());
    }, [locations.map(l => l.id).join(',')]);

    const handleSignInGuest = () => {
        const guestUser: User = { uid: `guest_${Date.now()}`, name: 'Guest', type: 'guest' };
        setUser(guestUser);
    };

    const handleLoginAdmin = async (email: string, password: string): Promise<boolean> => {
        try {
            const userCredential = await signInWithEmailAndPassword(auth, email, password);
            const userDoc = await getDoc(doc(db, "users", userCredential.user.uid));
            if (userDoc.exists() && userDoc.data().type === 'admin') {
                return true;
            } else {
                await firebaseSignOut(auth);
                return false;
            }
        } catch (error) {
            console.error("Admin login failed:", error);
            return false;
        }
    };

    const handleSignUpAdmin = async (email: string, password: string, name: string): Promise<boolean> => {
        try {
            const userCredential = await createUserWithEmailAndPassword(auth, email, password);
            await updateProfile(userCredential.user, { displayName: name });
            const newUser: User = { uid: userCredential.user.uid, email, name, type: 'admin' };
            await setDoc(doc(db, "users", userCredential.user.uid), newUser);
            return true;
        } catch (error) {
            console.error("Admin sign-up failed:", error);
            return false;
        }
    };

    const handleSignOut = async () => {
        if (user && user.type !== 'guest') {
            await firebaseSignOut(auth);
        } else {
            setUser(null);
        }
    };

    const handleSaveAdminSettings = async (data: { name: string; newPassword?: string; currentPassword: string }): Promise<{ success: boolean; message: string }> => {
        if (!user || user.type !== 'admin' || !auth.currentUser) return { success: false, message: "User not authorized." };

        const { name, newPassword, currentPassword } = data;
        const credential = EmailAuthProvider.credential(auth.currentUser.email!, currentPassword);

        try {
            await reauthenticateWithCredential(auth.currentUser, credential);
            const batch = writeBatch(db);

            if (name !== user.name) {
                await updateProfile(auth.currentUser, { displayName: name });
                batch.update(doc(db, "users", user.uid), { name });
            }
            if (newPassword) {
                await updatePassword(auth.currentUser, newPassword);
            }
            await batch.commit();
            return { success: true, message: "Settings updated successfully!" };
        } catch (error: any) {
            return { success: false, message: error.code === 'auth/wrong-password' ? 'Incorrect current password.' : 'Failed to update settings.' };
        }
    };

    const handleAddLocation = async (data: Partial<Location>, coords: Coords) => await addDoc(collection(db, "locations"), { name: data.name || 'New', description: data.description || '', iconId: data.iconId || 'main', x: coords.x, y: coords.y });
    const handleDeleteLocation = async (id: string) => await deleteDoc(doc(db, "locations", id));
    const handleUpdateLocation = async (loc: Location) => await setDoc(doc(db, "locations", loc.id), { name: loc.name, description: loc.description, x: loc.position.x, y: loc.position.y, iconId: loc.iconId, streetViewImage: loc.streetViewImage }, { merge: true });

    const handleAddEvent = async (data: { name: string; description: string }, coords: Coords) => await addDoc(collection(db, "events"), { ...data, x: coords.x, y: coords.y });
    const handleDeleteEvent = async (id: string) => await deleteDoc(doc(db, "events", id));

    const handleAddReview = async (locId: string, review: { rating: number; comment: string }) => user && addDoc(collection(db, `locations/${locId}/reviews`), { ...review, author: user.name, date: new Date().toISOString() });
    const handleDeleteReview = async (locId: string, reviewId: string) => await deleteDoc(doc(db, `locations/${locId}/reviews`, reviewId));

    const handleAddFaculty = async (locId: string, data: Omit<Faculty, 'id'>) => await addDoc(collection(db, `locations/${locId}/faculty`), data);
    const handleDeleteFaculty = async (locId: string, facultyId: string) => await deleteDoc(doc(db, `locations/${locId}/faculty`, facultyId));

    const handleAddNotice = async (locId: string, data: { title: string; content: string }) => user && addDoc(collection(db, `locations/${locId}/notices`), { ...data, date: new Date().toISOString(), author: user.name });
    const handleDeleteNotice = async (locId: string, noticeId: string) => await deleteDoc(doc(db, `locations/${locId}/notices`, noticeId));


    if (isLoading) {
        return <div className="w-screen h-screen flex items-center justify-center bg-gray-900 text-white">Loading Firebase Data...</div>;
    }

    const AppView = viewMode === 'classic' ? ClassicApp : FuturisticApp;

    return (
        <>
            <AppView 
                onToggleViewMode={() => setViewMode(prev => prev === 'classic' ? 'futuristic' : 'classic')}
                locations={locations}
                events={events}
                user={user}
                onUpdateLocation={handleUpdateLocation}
                onAddLocation={handleAddLocation}
                onDeleteLocation={handleDeleteLocation}
                onAddEvent={handleAddEvent}
                onDeleteEvent={handleDeleteEvent}
                onAddReview={handleAddReview as any}
                onDeleteReview={handleDeleteReview}
                onAddFaculty={handleAddFaculty as any}
                onDeleteFaculty={handleDeleteFaculty}
                onAddNotice={handleAddNotice}
                onDeleteNotice={handleDeleteNotice}
                onOpenAuthModal={() => setAuthModalOpen(true)}
                onSignOut={handleSignOut}
                onOpenAdminSettingsModal={() => setAdminSettingsModalOpen(true)}
            />

            {isAuthModalOpen && (
                <AuthModal 
                    onClose={() => setAuthModalOpen(false)} 
                    onSignInGuest={handleSignInGuest}
                    onLoginAdmin={handleLoginAdmin}
                    onSignUpAdmin={handleSignUpAdmin}
                />
            )}

            {isAdminSettingsModalOpen && user?.type === 'admin' && (
                <AdminSettingsModal 
                    user={user}
                    onClose={() => setAdminSettingsModalOpen(false)} 
                    onSave={handleSaveAdminSettings}
                />
            )}
        </>
    );
};

const Root: React.FC = () => (
    <Router>
        <Routes>
            <Route path="/" element={<App />} />
            <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
    </Router>
);

export default Root;
