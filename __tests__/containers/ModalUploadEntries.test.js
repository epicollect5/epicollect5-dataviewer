jest.mock('axios');

import React from 'react';
import { shallow } from 'enzyme';
import { createStore, applyMiddleware } from 'redux';
import thunk from 'redux-thunk';
import promiseMiddleware from 'redux-promise-middleware';
import axios from 'axios';
import reducers from 'reducers';
import ModalUploadEntries from 'containers/ModalUploadEntries';
import TableUploadWrapper from 'components/TableUploadWrapper';
import PARAMETERS from 'config/parameters';

const FORM_REF = 'form-1';

//the server sends meta.project_mapping as a compact array ordered by map_index:
//map_index 2 is at list position 1, so the list position is not the map_index.
//Before the change, gapped mappings arrived as an object keyed by map_index:
//{ "0": {...}, "2": {...} }
const PROJECT_MAPPING = [
    { name: 'EC5_AUTO', forms: { [FORM_REF]: {} }, map_index: 0, is_default: true },
    { name: 'GIS', forms: { [FORM_REF]: {} }, map_index: 2, is_default: false }
];

//the promise library used by the requests util keeps a private reference to the
//real setTimeout, so the fake timers do not flush it: a real wait is needed
const realSetTimeout = setTimeout;
const waitReal = (ms) => new Promise((resolve) => realSetTimeout(resolve, ms));

//run the upload timeouts and then let the promise chain settle
const settle = (times) => {
    let chain = Promise.resolve();
    for (let i = 0; i < (times || 4); i++) {
        chain = chain
            .then(() => {
                jest.runAllTimers();
            })
            .then(() => waitReal(30));
    }
    return chain;
};

//run the upload timeouts once and let the promise chain settle
const settleOnce = () => {
    jest.runAllTimers();
    return waitReal(30);
};

//the modal reads the project mapping of the current form, the hierarchy
//navigator and the entries to upload from the store
const getWrapper = (reverseEntries, options = {}) => {
    const store = createStore(reducers, {
        projectReducer: {
            projectDefinition: {
                project: {
                    slug: 'a-project',
                    forms: []
                }
            },
            projectExtra: {},
            projectMapping: options.projectMapping || PROJECT_MAPPING
        },
        navigationReducer: {
            hierarchyNavigator: [{
                formRef: FORM_REF,
                parentEntryUuid: null,
                parentEntryTitle: null
            }],
            currentFormRef: FORM_REF,
            currentBranchRef: null,
            currentBranchOwnerUuid: null,
            currentBranchOwnerEntryTitle: null,
            branchBackLink: null,
            isViewingChildren: false
        },
        modalReducer: {
            entryUuid: null,
            showModalUploadEntries: true,
            uploadTablePageStart: 0,
            uploadTablePageEnd: 0,
            uploadTablePrevBtnEnabled: false,
            uploadTableNextBtnEnabled: false
        },
        tableReducer: {
            reverseEntries,
            filterByFailed: false
        },
        drawerReducer: {
            activeMapping: options.activeMapping || PROJECT_MAPPING[0]
        }
    }, applyMiddleware(promiseMiddleware(), thunk));

    return shallow(<ModalUploadEntries />, { context: { store } }).dive();
};

describe('(Container) ModalUploadEntries', () => {

    beforeEach(() => {
        //the uploads are chained with a timeout between them
        jest.useFakeTimers();
        axios.post.mockReset();
        //the table refresh the modal triggers when it closes never answers here
        axios.get.mockReset();
        axios.get.mockReturnValue(new Promise(() => {}));
    });

    afterEach(() => {
        jest.useRealTimers();
    });

    it('should pick the mapping by map_index, not by list position', () => {
        //activeMapping is map_index 2, which sits at list position 1:
        //projectMapping[2] is undefined on the compact array
        const wrapper = getWrapper([{ an: 'entry' }], { activeMapping: PROJECT_MAPPING[1] });
        wrapper.setState({ responses: [{}, {}] });
        wrapper.update();

        expect(wrapper.find(TableUploadWrapper).prop('mapping')).toBe(PROJECT_MAPPING[1].forms[FORM_REF]);
    });

    it('should report the entry as failed when the server never answers', () => {
        axios.post.mockReturnValue(Promise.reject(new Error('Network Error')));

        const wrapper = getWrapper([{ an: 'entry' }]);

        return settle().then(() => {
            const failedResponses = wrapper.state('failedResponses');

            expect(failedResponses).toHaveLength(2);
            expect(failedResponses[0].errors[0].source).toBe(PARAMETERS.UPLOAD_ERRORS.CLIENT_SOURCE);
            expect(failedResponses[0].errors[0].code).toBe(PARAMETERS.UPLOAD_ERRORS.CLIENT_CODE);
            expect(failedResponses[0].errors[0].title).toBe(PARAMETERS.LABELS.FILE_UPLOAD_NETWORK_ERROR);
            //the entry is reported as failed, so it can be uploaded again
            expect(wrapper.instance().failedReverseEntries).toEqual([{ an: 'entry' }, { an: 'entry' }]);
        });
    });

    it('should carry on with the next entry after a failure', () => {
        axios.post
            .mockReturnValueOnce(Promise.reject(new Error('Network Error')))
            .mockReturnValueOnce(Promise.resolve({ status: 200, data: { data: { code: 'ec5_357' } } }));

        const wrapper = getWrapper([{ an: 'entry-1' }, { an: 'entry-2' }]);

        return settle().then(() => {
            //the second entry was uploaded, so the upload did not stop
            expect(axios.post).toHaveBeenCalledTimes(2);
            //only the first entry failed
            expect(wrapper.state('failedResponses')).toHaveLength(2);
            expect(wrapper.state('responses')).toHaveLength(4);
        });
    });

    it('should ignore a late failure from a stopped upload', () => {
        let rejectFirstRequest;
        axios.post
            .mockReturnValueOnce(new Promise((resolve, reject) => {
                rejectFirstRequest = reject;
            }))
            .mockReturnValueOnce(Promise.resolve({ status: 200, data: { data: { code: 'ec5_357' } } }));

        const wrapper = getWrapper([{ an: 'entry-1' }]);

        return settle()
            .then(() => {
                //the first entry is being uploaded, its request is still in flight
                expect(axios.post).toHaveBeenCalledTimes(1);

                //the user stops the upload and starts a new one
                wrapper.instance().wasInterruptedUpload = true;
                wrapper.instance().isFirstRun = true;
                wrapper.setProps({});

                return settle();
            })
            .then(() => {
                //the new round uploaded its entry
                expect(axios.post).toHaveBeenCalledTimes(2);
                expect(wrapper.state('responses')).toHaveLength(2);

                //the request of the stopped round fails, late
                rejectFirstRequest(new Error('Network Error'));

                return settle();
            })
            .then(() => {
                //the late failure must not touch the new round
                expect(wrapper.state('failedResponses')).toHaveLength(0);
                expect(wrapper.state('responses')).toHaveLength(2);
                //and it must not start another upload
                expect(axios.post).toHaveBeenCalledTimes(2);
            });
    });

    it('should ignore a late response from a stopped upload', () => {
        let resolveFirstRequest;
        axios.post
            .mockReturnValueOnce(new Promise((resolve) => {
                resolveFirstRequest = resolve;
            }))
            .mockReturnValueOnce(Promise.resolve({ status: 200, data: { data: { code: 'ec5_357' } } }));

        const wrapper = getWrapper([{ an: 'entry-1' }]);

        return settle()
            .then(() => {
                expect(axios.post).toHaveBeenCalledTimes(1);

                //the user stops the upload and starts a new one
                wrapper.instance().wasInterruptedUpload = true;
                wrapper.instance().isFirstRun = true;
                wrapper.setProps({});

                return settle();
            })
            .then(() => {
                expect(axios.post).toHaveBeenCalledTimes(2);
                expect(wrapper.state('responses')).toHaveLength(2);

                //the request of the stopped round answers, late
                resolveFirstRequest({ status: 200, data: { data: { code: 'ec5_357' } } });

                return settle();
            })
            .then(() => {
                //the late response must not touch the new round
                expect(wrapper.state('failedResponses')).toHaveLength(0);
                expect(wrapper.state('responses')).toHaveLength(2);
                //and it must not start another upload
                expect(axios.post).toHaveBeenCalledTimes(2);
            });
    });

    it('should carry on with the upload when the user cancels the confirmation', () => {
        //three entries: one is uploaded, one is waiting to be sent and one is
        //still queued, so the modal asks for a confirmation
        axios.post.mockReturnValue(Promise.resolve({ status: 200, data: { data: { code: 'ec5_357' } } }));

        const wrapper = getWrapper([{ an: 'entry-1' }, { an: 'entry-2' }, { an: 'entry-3' }]);

        return settleOnce()
            .then(() => {
                //the first entry is uploaded, the second one is waiting to be sent
                expect(axios.post).toHaveBeenCalledTimes(1);

                //the user closes the modal but cancels the confirmation
                window.confirm = jest.fn(() => false);
                wrapper.instance().close();

                //the upload carries on, the waiting entry is sent
                jest.runAllTimers();

                return waitReal(30);
            })
            .then(() => {
                expect(axios.post).toHaveBeenCalledTimes(2);

                //stop the upload, so that nothing is left pending for the next test
                window.confirm = jest.fn(() => true);
                wrapper.instance().close();

                return waitReal(30);
            });
    });

    it('should not upload an entry after the user stopped the upload', () => {
        //three entries: one is uploaded, one is waiting to be sent and one is
        //still queued, so the modal asks for a confirmation
        axios.post.mockReturnValue(Promise.resolve({ status: 200, data: { data: { code: 'ec5_357' } } }));

        const wrapper = getWrapper([{ an: 'entry-1' }, { an: 'entry-2' }, { an: 'entry-3' }]);

        return settleOnce()
            .then(() => {
                //the first entry is uploaded, the second one is waiting to be sent
                expect(axios.post).toHaveBeenCalledTimes(1);

                //the user stops the upload
                window.confirm = jest.fn(() => true);
                wrapper.instance().close();

                //the waiting entry must not reach the server
                jest.runAllTimers();

                return waitReal(30);
            })
            .then(() => {
                expect(axios.post).toHaveBeenCalledTimes(1);
            });
    });

    it('should not add a result after the modal was closed', () => {
        let resolveRequest;
        axios.post.mockReturnValueOnce(new Promise((resolve) => {
            resolveRequest = resolve;
        }));

        const wrapper = getWrapper([{ an: 'entry-1' }]);

        return settleOnce()
            .then(() => {
                expect(axios.post).toHaveBeenCalledTimes(1);

                //the user closes the modal while the entry is still in flight
                wrapper.instance().close();

                //the request answers, late
                resolveRequest({ status: 200, data: { data: { code: 'ec5_357' } } });

                return settleOnce();
            })
            .then(() => {
                //the late response must not add a result after the close
                expect(wrapper.state('responses')).toHaveLength(0);
            });
    });

    it('should start a new run with empty results', () => {
        axios.post.mockReturnValue(Promise.resolve({ status: 200, data: { data: { code: 'ec5_357' } } }));

        const wrapper = getWrapper([{ an: 'entry-1' }]);
        //the results of a previous run are still in the state
        wrapper.setState({ responses: [{ a: 'stale result' }] });

        //a new run starts
        wrapper.instance().isFirstRun = true;
        wrapper.setProps({});

        return settleOnce().then(() => {
            //the stale result is gone, only the new run's one is left
            expect(wrapper.state('responses')).toHaveLength(2);
            expect(wrapper.state('responses')).not.toContainEqual({ a: 'stale result' });
        });
    });
});
